# SPDX-License-Identifier: GPL-3.0-or-later
# Builds app/elsewise_app/data/common_words.txt from dictionary-en 4.0.0 (npm):
#   python3 expand_dic.py index.aff index.dic common_words.txt
"""Expand a Hunspell .dic/.aff (simple SFX/PFX, cross products) to word forms.
Writes lowercase everyday forms: entries that are lowercase in the .dic, minus
any form that also appears as a capitalised entry or form (names)."""
import re, sys
aff, dic, out = sys.argv[1:4]
rules = {}
cur = None
for line in open(aff, encoding='utf-8'):
    p = line.split()
    if len(p) >= 4 and p[0] in ('SFX', 'PFX') and p[2] in ('Y', 'N') and p[3].isdigit():
        rules[p[1]] = {'kind': p[0], 'cross': p[2] == 'Y', 'items': []}
        continue
    if len(p) >= 4 and p[0] in ('SFX', 'PFX') and p[1] in rules:
        strip = '' if p[2] == '0' else p[2]
        add = '' if p[3] == '0' else p[3].split('/')[0]
        cond = p[4] if len(p) > 4 else '.'
        rx = re.compile((cond + '$') if p[0] == 'SFX' else ('^' + cond))
        rules[p[1]]['items'].append((strip, add, rx))

def forms(word, flags):
    res = {word}
    sfx, pfx = [], []
    for f in flags:
        r = rules.get(f)
        if not r: continue
        for strip, add, rx in r['items']:
            if r['kind'] == 'SFX':
                if rx.search(word) and (not strip or word.endswith(strip)):
                    sfx.append(((word[:-len(strip)] if strip else word) + add, r['cross']))
            else:
                if rx.search(word) and (not strip or word.startswith(strip)):
                    pfx.append((add + (word[len(strip):] if strip else word), r['cross'], strip, add))
    for w, _ in sfx: res.add(w)
    for w, _, _, _ in pfx: res.add(w)
    for sw, sc in sfx:
        if not sc: continue
        for f in flags:
            r = rules.get(f)
            if not r or r['kind'] != 'PFX' or not r['cross']: continue
            for strip, add, rx in r['items']:
                if rx.search(sw) and (not strip or sw.startswith(strip)):
                    res.add(add + (sw[len(strip):] if strip else sw))
    return res

lines = open(dic, encoding='utf-8').read().splitlines()[1:]
lower, caps = set(), set()
for l in lines:
    if not l.strip(): continue
    w, _, fl = l.partition('/')
    fl = fl.split()[0] if fl else ''
    fs = forms(w, fl)
    if w[:1].isupper():
        caps |= {x.lower() for x in fs}
    elif w.islower() and w.isalpha():
        lower |= {x for x in fs if x.isalpha() and x.islower()}
keep = sorted(lower - caps)
open(out, 'w').write('\n'.join(keep) + '\n')
print(len(lower), len(caps), len(keep))
