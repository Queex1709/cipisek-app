"""Stáhne akce na maso z Kupi.cz a přepíše data/deals.json.
Při chybě nebo prázdném výsledku nechá původní data (aplikace si expirované nabídky odfiltruje sama)."""
import json, os, re, sys, urllib.parse, urllib.request
from datetime import date, datetime, timedelta, timezone
from bs4 import BeautifulSoup

UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'
CATS = {'chicken': 'kuřec', 'turkey': 'krůt', 'beef': 'hověz', 'pork': 'vepřov'}   # id → kmen slova, který musí být v názvu
SKIP = ('šťáv', 'viva', 'hamé', 'pikok', 'gustito', 'meining', 'veseko', 'fine life', 'sklenic', 'sous', 'trhan', 'uzen', 'salám', 'klobás', 'šunk', 'párek', 'párky', 'marin', 'paštik', 'konzerv',
        'hotov', 'polévk', 'nugget', 'řízek', 'špíz', 'kebab', 'burger', 'steak', 'plátky v', 've smetaně', 'tatarsk', 'křidél', 'křídl')
MAX_PER_CAT = 6
TODAY = datetime.now(timezone(timedelta(hours=1))).date()

def num(s):
    return float(s.replace('\xa0', '').replace(' ', '').replace(',', '.'))

def iso(d, m):
    y = TODAY.year
    dt = date(y, m, d)
    if (TODAY - dt).days > 180: dt = date(y + 1, m, d)   # leták přes Nový rok
    return dt.isoformat()

def validity(t):
    t = t.strip().lower()
    if 'dnes končí' in t: return None, TODAY.isoformat()
    if 'zítra končí' in t: return None, (TODAY + timedelta(days=1)).isoformat()
    ds = re.findall(r'(\d{1,2})\.\s*(\d{1,2})\.', t)
    if len(ds) >= 2: return iso(int(ds[0][0]), int(ds[0][1])), iso(int(ds[1][0]), int(ds[1][1]))
    if len(ds) == 1: return None, iso(int(ds[0][0]), int(ds[0][1]))
    return None, None

def parse(html, stem):
    out = []
    soup = BeautifulSoup(html, 'lxml')
    for wrap in soup.select('.group_discounts'):
        h = wrap.select_one('.product_name h2')
        if not h: continue
        a = h.select_one('a strong') or h.select_one('a')
        name = a.get_text(' ', strip=True)
        low = name.lower()
        if stem not in low or any(k in low for k in SKIP): continue
        pk = h.select_one('.nowrap')
        pack = pk.get_text(' ', strip=True).replace('.', ',') if pk else ''
        avg = wrap.select_one('.avg_price span')
        for row in wrap.select('.discount_row'):
            try:
                store = ' '.join(row.select_one('.discounts_shop_name').get_text().split())
                price = num(row.select_one('.discount_price_value').get_text().replace('Kč', ''))
            except Exception:
                continue
            unit = None
            u = row.select_one('.price_per_unit')
            if u:
                m = re.search(r'([\d\s,\xa0]+)\s*Kč\s*/\s*(100\s*g|kg|l|ks)', u.get_text(' ', strip=True))
                if m:
                    v = num(m.group(1))
                    if '100' in m.group(2): v *= 10
                    unit = round(v, 2)
            kg = None
            m = re.search(r'([\d,.]+)\s*(kg|g)\b', pack)
            if m:
                kg = num(m.group(1)) / (1000 if m.group(2) == 'g' else 1)
            if not pack and unit: kg = price / unit; pack = (f"{kg:.2f}".replace('.', ',').rstrip('0').rstrip(',') + ' kg')
            if not unit and kg: unit = round(price / kg, 2)
            frm, to = validity((row.select_one('.discounts_validity') or row).get_text(' ', strip=True))
            was = None
            if avg:
                try: was = num(avg.get_text())
                except Exception: pass
            it = {'name': name, 'pack': pack, 'store': store, 'price': price}
            if was and was > price and was < price * 4: it['was'] = was
            if unit: it['unit'] = f"{unit:.2f}".replace('.', ',') + ' Kč/kg'
            if frm: it['from'] = frm
            if to: it['to'] = to
            if re.search(r'club|klub|kart|app', row.get_text(' ', strip=True).lower()): it['club'] = True
            it['_u'] = unit or 9999
            out.append(it)
    seen, res = set(), []
    for it in sorted(out, key=lambda x: x['_u']):
        k = (it['name'], it['store'])
        if k in seen: continue
        seen.add(k); res.append(it)
    for it in res: it.pop('_u')
    return res[:MAX_PER_CAT]

def main():
    d = json.load(open('data/deals.json', encoding='utf-8'))
    changed = 0
    for c in d['cats']:
        if c['id'] not in CATS: continue
        try:
            req = urllib.request.Request('https://www.kupi.cz/hledej?f=' + urllib.parse.quote(c['q']), headers={'User-Agent': UA, 'Accept-Language': 'cs'})
            html = urllib.request.urlopen(req, timeout=30).read().decode('utf-8', 'replace')
            items = parse(html, CATS[c['id']])
        except Exception as e:
            print('CHYBA', c['id'], e); continue
        print(c['id'], len(items))
        if items:
            keys = {(i['name'], i['store']) for i in items}
            old = [i for i in c.get('items', []) if (i['name'], i['store']) not in keys and (not i.get('to') or i['to'] >= TODAY.isoformat())]
            c['items'] = (items + old)[:MAX_PER_CAT + 2]; changed += 1
    if changed:
        d['updated'] = datetime.now(timezone(timedelta(hours=1))).replace(microsecond=0).isoformat()
        json.dump(d, open('data/deals.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    else:
        print('Nic nového, data zůstávají.')

main()
