import json,os,re,time,urllib.request,urllib.error

def query(q):
    request=urllib.request.Request('https://api.stratz.com/graphql',data=json.dumps({'query':q}).encode(),headers={'Authorization':'Bearer '+os.environ['STRATZ_API_TOKEN'],'User-Agent':'STRATZ_API','Content-Type':'application/json'})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request,timeout=55) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            content=error.read().decode()
            duration=re.search(r'frees up in (\d+) minutes?',content)
            if not duration or attempt==3:
                raise
            delay=(int(duration[1])+1)*60
            print('Waiting for the STRATZ IP quota',delay,flush=True)
            time.sleep(delay)

schema=query('{ event:__type(name:"AbilityLearnEventsType"){fields{name description}} a:__type(name:"PlayerAbilityType"){fields{name description}} player:__type(name:"PlayerType"){fields{name args{name}}} root:__type(name:"DotaQuery"){fields{name args{name}}} }')
for name, fields in schema['data'].items():
    if fields:
        print(name, [field for field in fields['fields'] if name in ('event','a') or 'match' in field['name'].lower()], flush=True)

selection='id players { position heroId isVictory abilities { abilityId level time isTalent } }'
data=query('{ '+ ' '.join(f'm{id}: match(id: {id}) {{ {selection} }}' for id in (9109982734,9109962400,9109972470))+' }')
if data.get('errors'): print(data['errors'])
for match in (data.get('data') or {}).values():
    for player in match['players'] or []:
        if player['position'] in ('POSITION_4','POSITION_5'):
            print(match['id'],player['heroId'],player['position'],player['isVictory'],[(a['abilityId'],a['level'],a['time'],a['isTalent']) for a in player['abilities'] or []],flush=True)
