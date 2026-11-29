import json,os,urllib.request
def query(q):
    headers={'Authorization':'Bearer '+os.environ['STRATZ_API_TOKEN'],'User-Agent':'STRATZ_API','Content-Type':'application/json'}
    req=urllib.request.Request('https://api.stratz.com/graphql',data=json.dumps({'query':q}).encode(),headers=headers)
    with urllib.request.urlopen(req,timeout=45) as res:
        return json.load(res)
shape='name description type { kind name ofType { kind name ofType { kind name } } } args {name type {kind name ofType {kind name ofType {kind name}}}}'
data=query('{__schema {queryType{name} types{name}}}')

names=[t['name'] for t in data.get('data',{}).get('__schema',{}).get('types',[]) if t['name'] in ['DotaQuery','HeroGuideListType','HeroGuideType','MatchPlayerPlaybackDataType','MatchPlayerInventoryType','MatchPlayerInventoryObjectType','PlayerAbilityType','ConstantsQuery','Constants','HeroPositionTimeDetailType'] or any(s in t['name'].lower() for s in ['findmatch','guide','filtermatch','gameversion'])]
r=query('{'+' '.join(f'a{i}:__type(name:"{n}"){{name fields{{{shape}}} inputFields{{name type{{name ofType{{name}}}}}}}}' for i,n in enumerate(names))+'}')
for item in (r.get('data') or {}).values():
    if not item: continue
    print(item['name'], 'fields',[(f['name'],f['type'].get('name') or (f['type'].get('ofType') or {}).get('name') or ((f['type'].get('ofType') or {}).get('ofType') or {}).get('name'),[(a['name'],a['type'].get('name') or (a['type'].get('ofType') or {}).get('name') or ((a['type'].get('ofType') or {}).get('ofType') or {}).get('name')) for a in f['args']]) for f in (item['fields'] or [])])
    print('input',item['inputFields'])
for q in [
'{ heroStats { guide(heroId:62, positionId:POSITION_4, take:10) { __typename } winGameVersion(take:1, bracketIds:[DIVINE,IMMORTAL], positionIds:[POSITION_4], gameModeIds:[ALL_PICK_RANKED]) { heroId gameVersionId matchCount winCount } } }',
'{ match(id:9107740595) { id gameVersionId averageRank players { heroId position abilities { __typename } stats { networthPerMinute inventoryReport { __typename } } } } }'
]:
    print(json.dumps(query(q))[:13000])
