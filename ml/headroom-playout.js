/* 플레이아웃 정책 비교 — 신경망(ml/fast-net.js) vs 휴리스틱. 같은 PUCT·프라이어, 시뮬 수 고정이라 CPU 경합이 점수를 왜곡하지 않는다.
 * 사용: MAXP=<쌍수> node ml/headroom-playout.js <신경망 시뮬> <휴리스틱 시뮬> <시드시작> <최대초> <out.jsonl>   (docs/4DAN-PROTOCOL.md §1-9) */
'use strict';
var R=process.env.TICHU_ROOT||require('path').join(__dirname,'..'),C=require(R+'/shared/tichu-core.js'),B=require(R+'/shared/bots.js'),HY=require(R+'/shared/hybrid-bot.js');
var F=require('./fast-net.js').load(R+'/shared/weights-super3.json'),hy=HY.create(F);
var nN=+process.argv[2],nH=+process.argv[3],sd=+process.argv[4],secs=+process.argv[5],fs=require('fs'),out=process.argv[6];
var tN=0,cN=0,tH=0,cH=0,end=Date.now()+secs*1000;
function round(seed,side){var g=new C.Game({seed:seed,targetScore:500}),h=[],k=0;
  while(g.phase!=='roundEnd'&&g.phase!=='gameEnd'&&++k<800){var w=g.waitingOn();if(!w.length)return null;var s=w[0],a;
    if(g.phase==='play'&&g.turnSeat===s&&g.finished.indexOf(s)<0){var neu=(s%2)===side,t=Date.now();
      a=hy.decidePuct(g,s,h,{budgetMs:1e9,c:1.0,repCap:neu?nN:nH,playout:neu?'neural':undefined});
      if(neu){tN+=Date.now()-t;cN++;}else{tH+=Date.now()-t;cH++;}
    }else a=B.botDecide(g,s,'normal');
    if(!a)return null;if(a.seat==null)a.seat=s;if(!g.apply(a).ok)return null;
    if(a.type==='pass_turn')h.push({s:s,t:'pass',r:0,l:0});else if(a.type==='play_cards'){var la=g.lastAction;if(la&&la.combo)h.push({s:s,t:la.combo.type,r:la.combo.rank,l:la.combo.length});}}
  if(!g.roundSummary)return null;var d=g.roundSummary.deltas;return side===0?d.teamA-d.teamB:d.teamB-d.teamA;}
var np=0,MAXP=+process.env.MAXP||1e9;for(;Date.now()<end&&np<MAXP;sd++,np++){var x=round(sd,0),y=round(sd,1);if(x==null||y==null){fs.appendFileSync(out,JSON.stringify({sd:sd,bad:1})+'\n');continue;}
  fs.appendFileSync(out,JSON.stringify({sd:sd,v:(x+y)/2,msN:Math.round(tN/cN),msH:Math.round(tH/cH)})+'\n');}
