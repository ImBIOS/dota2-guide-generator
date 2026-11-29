import json,os,urllib.request,urllib.error
def query(q):
    req=urllib.request.Request('https://api.stratz.com/graphql',data=json.dumps({'query':q}).encode(),headers={'Authorization':'Bearer '+os.environ['STRATZ_API_TOKEN'],'User-Agent':'STRATZ_API','Content-Type':'application/json'})
    try:
        with urllib.request.urlopen(req,timeout=45) as r: return json.load(r)
    except urllib.error.HTTPError as e:
        print(e.code,e.read().decode()[:400], flush=True); return {}
for name,q in {
'schema':'{ a:__type(name:"MatchPlayerInventoryObjectType"){fields{name}} b:__type(name:"HeroPositionTimeDetailType"){fields{name}} c:__type(name:"StratzQuery"){fields{name args{name}}} d:__type(name:"MatchType"){fields{name args{name}}} e:__type(name:"MatchPlayerType"){fields{name args{name}}} f:__type(name:"ConstantQuery"){fields{name args{name}}} }',
'meta':'{constants{gameVersions{id name asOfDateTime}} heroStats{winGameVersion(take:1,bracketIds:[DIVINE,IMMORTAL],positionIds:[POSITION_4],gameModeIds:[ALL_PICK_RANKED]){heroId gameVersionId matchCount winCount}}}',
'guides':'{ heroStats { a:guide(heroId:62,positionId:POSITION_4,isPro:false,take:25) { heroId matchCount guides(take:20) { matchId createdDateTime neutralItemIds match { startDateTime gameVersionId gameMode leagueId averageRank durationSeconds } matchPlayer { position isVictory heroId } } } b:guide(heroId:1,positionId:POSITION_5,isPro:false,take:25) { heroId matchCount guides(take:20) { matchId createdDateTime neutralItemIds match { startDateTime gameVersionId gameMode leagueId averageRank durationSeconds } matchPlayer { position isVictory heroId } } } } }',
'aggregates':'{heroStats { a: itemNeutral(heroId:62,positionIds:[POSITION_4],bracketBasicIds:[DIVINE_IMMORTAL]) {itemId equippedMatchCount equippedMatchWinCount} b:itemStartingPurchase(heroId:62,bracketBasicIds:[DIVINE_IMMORTAL],positionIds:[POSITION_4]){itemId matchCount} c:abilityMinLevel(heroId:62,bracketBasicIds:[DIVINE_IMMORTAL],positionIds:[POSITION_4]){__typename} d:itemBootPurchase(heroId:62,bracketBasicIds:[DIVINE_IMMORTAL],positionIds:[POSITION_4]) {itemId timeAverage matchCount} e:stats(heroIds:[62],bracketBasicIds:[DIVINE_IMMORTAL],positionIds:[POSITION_4],groupByTime:true){__typename} }}',
}.items():
    data=query(q)
    if name=='meta' and 'data' in data:
        payload=data['data']; payload['constants']['gameVersions']=sorted(payload['constants']['gameVersions'],key=lambda v:v['id'])[-8:]; rows=payload['heroStats']['winGameVersion']; payload['heroStats']['winGameVersion']={'n':len(rows),'versions':sorted(set(r['gameVersionId'] for r in rows)),'sample':rows[:2]}
    print(name,json.dumps(data),flush=True)
