"""Stáhne akce z Kupi.cz a přepíše data/deals.json. Při chybě nebo prázdném výsledku nechá původní data."""
import json, os, sys, urllib.parse, urllib.request
UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'
os.makedirs('scripts/debug', exist_ok=True)
d = json.load(open('data/deals.json', encoding='utf-8'))
for c in d['cats']:
    if c['id'] not in ('pork', 'chicken'): continue
    url = 'https://www.kupi.cz/hledej?f=' + urllib.parse.quote(c['q'])
    try:
        req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept-Language': 'cs'})
        html = urllib.request.urlopen(req, timeout=30).read().decode('utf-8', 'replace')
        open(f"scripts/debug/{c['id']}.html", 'w', encoding='utf-8').write(html[:250000])
        print(c['id'], len(html))
    except Exception as e:
        print('CHYBA', c['id'], e)
