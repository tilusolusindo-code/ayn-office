import { hashToken, opaqueToken } from './repository'

interface QueryClient {
  query<Row>(sql: string, params: (string | number | null)[]): Promise<{ rows: Row[] }>
}

const sessionSeconds = 8 * 60 * 60
const tokenSeconds = 24 * 60 * 60
const now = 'ayn_office.epoch_seconds()'
let decoy: Promise<string> | undefined
/** bcrypt ignores everything after 72 bytes, so longer passwords are refused instead of silently cut. */
export const passwordMaxBytes = 72
const tooLong = (password: string) => new TextEncoder().encode(password).length > passwordMaxBytes
const normalized = (password: string) => password.normalize('NFC')

/** PostgreSQL counterpart of the D1 password flow. Every write is a single atomic statement. */
export function postgresPasswords(client: QueryClient) {
  return {
    async linkTarget(actorSubject: string, idHash: string, email: string) {
      const { rows } = await client.query<{ subject: string }>(`
        SELECT target.subject FROM ayn_office.sessions s
        JOIN ayn_office.active_mandates owner ON owner.subject=s.subject AND owner.role='owner'
        JOIN ayn_office.active_mandates member ON member.workspace_id=owner.workspace_id
        JOIN ayn_office.identities target ON target.subject=member.subject
        WHERE s.id_hash=$1 AND s.subject=$2 AND s.revoked_at IS NULL AND s.expires_at>${now}
          AND target.email=$3 LIMIT 1`, [idHash, actorSubject, email])
      return rows[0]?.subject
    },

    async allowAddress(address: string) {
      const { rows } = await client.query(`
        INSERT INTO ayn_office.login_throttle AS t(email,window_started_at,attempts) VALUES ($1,${now},1)
        ON CONFLICT(email) DO UPDATE SET
          attempts=CASE WHEN t.window_started_at<=${now}-900 THEN 1 ELSE t.attempts+1 END,
          window_started_at=CASE WHEN t.window_started_at<=${now}-900 THEN ${now} ELSE t.window_started_at END
        WHERE t.window_started_at<=${now}-900 OR t.attempts<20
        RETURNING email`, [`ip:${address}`])
      return rows.length === 1
    },

    async login(email: string, password: string) {
      const allowed = await client.query(`
        INSERT INTO ayn_office.login_throttle AS t(email,window_started_at,attempts) VALUES ($1,${now},1)
        ON CONFLICT(email) DO UPDATE SET
          attempts=CASE WHEN t.window_started_at<=${now}-900 THEN 1 ELSE t.attempts+1 END,
          window_started_at=CASE WHEN t.window_started_at<=${now}-900 THEN ${now} ELSE t.window_started_at END
        WHERE t.window_started_at<=${now}-900 OR t.attempts<5
        RETURNING email`, [email])
      if (!allowed.rows.length) return { status: 'limited' } as const

      if (tooLong(password)) return { status: 'rejected' } as const
      // Hashing and comparing happen in the database; unknown accounts are checked against a decoy hash.
      decoy ??= client.query<{ hash: string }>('SELECT ayn_office.hash_password($1) AS hash', [opaqueToken()])
        .then(result => result.rows[0]!.hash)
      const account = (await client.query<{ subject: string | null; password_hash: string | null; valid: boolean }>(`
        SELECT i.subject,c.password_hash,ayn_office.check_password($2,COALESCE(c.password_hash,$3)) AS valid
        FROM (SELECT $1::text AS email) q
        LEFT JOIN ayn_office.identities i ON i.email=q.email
        LEFT JOIN ayn_office.password_credentials c ON c.subject=i.subject`,
        [email, normalized(password), await decoy])).rows[0]
      if (!account?.subject || !account.password_hash || !account.valid) return { status: 'rejected' } as const

      const token = opaqueToken()
      const { rows } = await client.query(`
        WITH started AS (
          INSERT INTO ayn_office.sessions(id_hash,subject,started_at,expires_at)
          SELECT $1,c.subject,${now},${now}+${sessionSeconds} FROM ayn_office.password_credentials c
          WHERE c.subject=$2 AND c.password_hash=$3
            AND EXISTS(SELECT 1 FROM ayn_office.active_mandates m WHERE m.subject=c.subject)
          RETURNING subject,started_at
        ), audited AS (
          INSERT INTO ayn_office.access_audit(action,actor_subject,occurred_at)
          SELECT 'session.started.password',subject,started_at FROM started
        ), cleared AS (
          DELETE FROM ayn_office.login_throttle WHERE email=$4 AND EXISTS(SELECT 1 FROM started)
        )
        SELECT subject FROM started`, [await hashToken(token), account.subject, account.password_hash, email])
      return rows.length ? { status: 'ok', token } as const : { status: 'rejected' } as const
    },

    /** The caller must already have checked that the actor may issue a link for this subject. */
    async issueSetupToken(subject: string, issuedBy: string) {
      const token = opaqueToken()
      await client.query(`
        WITH cancelled AS (
          UPDATE ayn_office.password_setup_tokens SET used_at=${now} WHERE subject=$2 AND used_at IS NULL
        ), issued AS (
          INSERT INTO ayn_office.password_setup_tokens(token_hash,subject,issued_by,issued_at,expires_at)
          VALUES ($1,$2,$3,${now},${now}+${tokenSeconds}) RETURNING subject
        )
        INSERT INTO ayn_office.access_audit(action,actor_subject,target_id,occurred_at)
        SELECT 'password.link.issued',$3,subject,${now} FROM issued`, [await hashToken(token), subject, issuedBy])
      return token
    },

    async redeemSetupToken(token: string, password: string) {
      const tokenHash = await hashToken(token)
      const usable = `token_hash=$1 AND used_at IS NULL AND expires_at>${now}`
      if (!(await client.query(`SELECT 1 FROM ayn_office.password_setup_tokens WHERE ${usable}`, [tokenHash])).rows.length) return false
      if (tooLong(password)) return false
      const { rows } = await client.query(`
        WITH used AS (
          UPDATE ayn_office.password_setup_tokens SET used_at=${now} WHERE ${usable} RETURNING subject
        ), saved AS (
          INSERT INTO ayn_office.password_credentials(subject,password_hash,updated_at)
          SELECT subject,ayn_office.hash_password($2),${now} FROM used
          ON CONFLICT(subject) DO UPDATE SET password_hash=excluded.password_hash,updated_at=excluded.updated_at
        ), revoked AS (
          UPDATE ayn_office.sessions SET revoked_at=${now}
          WHERE revoked_at IS NULL AND subject IN (SELECT subject FROM used)
        ), audited AS (
          INSERT INTO ayn_office.access_audit(action,actor_subject,target_id,occurred_at)
          SELECT 'password.set',subject,subject,${now} FROM used
        )
        SELECT subject FROM used`, [tokenHash, normalized(password)])
      return rows.length === 1
    },
  }
}
