// Callers supply fixed SQL aliases only, never values from requests.
const midnight = (snapshot:string) =>
  `(EXTRACT(EPOCH FROM (${snapshot}.business_date::timestamp AT TIME ZONE 'Asia/Jakarta'))*1000)`

/** A receipt cannot validate a snapshot just by sharing its composite key. */
export const validWibSnapshot = (snapshot:'s'|'prior') =>
  `(${snapshot}.window_to_ms=${midnight(snapshot)}
    AND ${snapshot}.window_from_ms=${snapshot}.window_to_ms-86400000
    AND ${snapshot}.watermark_ms BETWEEN ${snapshot}.window_to_ms AND ${snapshot}.captured_at_ms
    AND ${snapshot}.captured_at_ms>=${snapshot}.window_to_ms+10800000)`

export const validWibReceipt = (snapshot:'s'|'prior',receipt:'p'|'earlier') =>
  `(${validWibSnapshot(snapshot)}
    AND ${receipt}.published_at_ms>=GREATEST(${snapshot}.captured_at_ms,${snapshot}.window_to_ms+21600000))`
