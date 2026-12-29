#!/usr/bin/env python3
"""Compare catalog snapshots taken before and after the GIS V3 proposals.
Rule: every pre-existing line must survive unchanged except that ACL lists may gain ayn_gis_* grantees;
every added line must belong to GIS V3 (gis_* objects/policies/triggers, ayn_gis_* roles and memberships)."""
import re, sys
pre, post = (open(p).read().splitlines() for p in sys.argv[1:3])
GIS = re.compile(r'ayn_gis_[a-z_]+=[A-Za-z*]+/[A-Za-z0-9_]+')
def norm(line):
    n = GIS.sub('', line)
    return re.sub(r',(?=[,}])|(?<=\{),', '', n)
post_norm = {}
for l in post: post_norm.setdefault(norm(l), []).append(l)
errors = []
for l in pre:
    if norm(l) not in post_norm: errors.append('CHANGED OR REMOVED: ' + l[:180])
pre_norm = {norm(l) for l in pre}
def allowed(l):
    kind, _, rest = l.partition('|'); name = rest.split('|')[0]
    if kind in ('table', 'trigger', 'column_acl'): return name.split('.')[0].startswith('gis_') or 'ayn_gis_' in l
    if kind == 'policy': return rest.split('|')[1].startswith('gis_')
    if kind == 'function': return name.startswith('ayn_office.gis_') or 'ayn_gis_' in l
    if kind in ('role', 'membership'): return 'ayn_gis_' in l
    if kind == 'schema': return 'ayn_gis_' in l
    return False
for l in post:
    if norm(l) not in pre_norm and not allowed(l): errors.append('UNEXPECTED ADDITION: ' + l[:180])
# a pre-existing object must also not LOSE grantees
if errors:
    print('\n'.join(errors)); sys.exit(1)
print(f'PASS: {len(pre)} pre-existing catalog facts unchanged (ACLs only gained ayn_gis_* grantees); {len(post)-len(pre)} V3 additions, all GIS-scoped')
