import json,os,urllib.request
def query(q):
    headers={'Authorization':'Bearer '+os.environ['STRATZ_API_TOKEN'],'User-Agent':'STRATZ_API','Content-Type':'application/json'}
    req=urllib.request.Request('https://api.stratz.com/graphql',data=json.dumps({'query':q}).encode(),headers=headers)
    with urllib.request.urlopen(req,timeout=45) as res:
        return json.load(res)
shape='name description type { kind name ofType { kind name ofType { kind name } } } args {name type {kind name ofType {kind name ofType {kind name}}}}'
data=query('{__schema {queryType{name} types{name}}}')
print(json.dumps(data)[:40000])
names=[t['name'] for t in data.get('data',{}).get('__schema',{}).get('types',[]) if t['name'] in ['Query','HeroStatsQuery','MatchType','MatchPlayerType','MatchPlayerStatsType','MatchQuery','ConstantsQuery'] or any(s in t['name'].lower() for s in ['purchase','neutral','matchrequest','herostatswin','matchfilter','gameversion'])]
r=query('{'+' '.join(f'a{i}:__type(name:"{n}"){{name fields{{{shape}}} inputFields{{name type{{name ofType{{name}}}}}}}}' for i,n in enumerate(names))+'}')
for item in (r.get('data') or {}).values():
    if not item: continue
    print(item['name'], 'fields',[(f['name'],f['type'].get('name') or (f['type'].get('ofType') or {}).get('name') or ((f['type'].get('ofType') or {}).get('ofType') or {}).get('name'),[(a['name'],a['type'].get('name') or (a['type'].get('ofType') or {}).get('name') or ((a['type'].get('ofType') or {}).get('ofType') or {}).get('name')) for a in f['args']]) for f in (item['fields'] or [])])
    print('input',item['inputFields'])
for q in [
'{ heroStats { stats(heroIds:[62], bracketBasicIds:[DIVINE_IMMORTAL], positionIds:[POSITION_4]) { matchCount } itemFullPurchase(heroId:62, bracketBasicIds:[DIVINE_IMMORTAL], positionIds:[POSITION_4]) {itemId time matchCount winCount} itemNeutral(heroId:62, bracketBasicIds:[DIVINE_IMMORTAL], positionIds:[POSITION_4]) {itemId matchCount equippedMatchCount equippedMatchWinCount} } }',
'{ match(id:9107740595) { id startDateTime durationSeconds players { heroId position stats { itemPurchases { time itemId } } } } }'
]:
    print(json.dumps(query(q))[:6000])
