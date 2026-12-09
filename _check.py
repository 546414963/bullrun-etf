import json
d = open(r'D:\AAAIworkplace\TraeCode\etf-cycwatch\web\data_etf_nasdaq.js').read()
cfg = json.loads(d.split('=',1)[1].rstrip(';'))
codes = cfg['config']['codes']
print('=== FUNDS scale ===')
for c in codes:
    f = cfg['funds'][c]
    print(f"  {c} {f['name']}: scale={f.get('scale')}, latest={f['latest']}, latestDate={f['latestDate']}")
print(f"\n=== BANNER ===")
print(f"  totalScale={cfg['banner'].get('totalScale')}")
print(f"  scaleTop3={cfg['banner'].get('scaleTop3')}")
print(f"  codesTop={cfg['banner'].get('codesTop')}")
