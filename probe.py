import json,os,urllib.request,urllib.error,time
def query(q):
    headers={'Authorization':'Bearer '+os.environ['STRATZ_API_TOKEN'],'User-Agent':'STRATZ_API','Content-Type':'application/json'}
    req=urllib.request.Request('https://api.stratz.com/graphql',data=json.dumps({'query':q}).encode(),headers=headers)
    for i in range(3):
        try:
            with urllib.request.urlopen(req,timeout=45) as res:
                return json.load(res)
        except urllib.error.HTTPError as e:
            print('HTTP',e.code,e.read(200))
            time.sleep(2+i)
    return {}
shape='name description type { kind name ofType { kind name ofType { kind name } } } args {name type {kind name ofType {kind name ofType {kind name}}}}'
data=query('{__schema {queryType{name} types{name}}}')

names=['ConstantQuery','StratzQuery','YogurtQuery','PlusQuery','MatchPlayerInventoryType','MatchPlayerInventoryObjectType','InventoryType','InventoryObjectType','FilterHeroWinRequestGroupBy','ItemType']
r=query('{'+' '.join(f'a{i}:__type(name:"{n}"){{name fields{{{shape}}} inputFields{{name type{{name ofType{{name}}}}}}}}' for i,n in enumerate(names))+'}')
for item in (r.get('data') or {}).values():
    if not item: continue
    print(item['name'], 'fields',[(f['name'],f['type'].get('name') or (f['type'].get('ofType') or {}).get('name') or ((f['type'].get('ofType') or {}).get('ofType') or {}).get('name'),[(a['name'],a['type'].get('name') or (a['type'].get('ofType') or {}).get('name') or ((a['type'].get('ofType') or {}).get('ofType') or {}).get('name')) for a in f['args']]) for f in (item['fields'] or [])])
    print('input',item['inputFields'])
qs=[
'{ constants { gameVersions { id name asOfDateTime } } heroStats { winGameVersion(heroIds:[62],take:3,skip:0,bracketIds:[DIVINE,IMMORTAL],positionIds:[POSITION_4],gameModeIds:[ALL_PICK_RANKED]) {heroId gameVersionId matchCount winCount} } }',
'{ heroStats { guide(heroId:62,positionId:POSITION_4,isPro:false,take:50) { matchCount guides(take:30) { matchId match { startDateTime gameVersionId gameMode leagueId averageRank } matchPlayer {position isVictory heroId} } } } }',
'{ heroStats { guide(heroId:1,positionId:POSITION_5,isPro:false,take:50) { matchCount guides(take:10) { matchId match { startDateTime gameVersionId gameMode leagueId averageRank } matchPlayer {position isVictory heroId} } } } }',
'{ match(id:9107740595) {players { heroId abilities {abilityId time level isTalent} stats {networthPerMinute} } } }',
'{heroStats { a: itemNeutral(heroId:62,positionIds:[POSITION_4]) {itemId equippedMatchCount} b:itemStartingPurchase(heroId:62,bracketBasicIds:[DIVINE_IMMORTAL],positionIds:[POSITION_4]){itemId matchCount} }}'
]
for q in qs:
    data=query(q)
    if data.get('data',{}).get('constants'):
        versions=data['data']['constants']['gameVersions']
        data['data']['constants']['gameVersions']=versions[-4:]+versions[:4]
    if data.get('data',{}).get('match'):
        data['data']['match']['players']=[p for p in data['data']['match']['players'] if p['heroId']==62]
    print(json.dumps(data)[:20000])
