/* super3 정책망의 등가 고속 추론: 희소 입력 + ReLU 0 건너뛰기 + 상태항 1회 계산. 가중치는 그대로. */
'use strict';
var path=require('path'),fs=require('fs');
var R=process.env.TICHU_ROOT || path.join(__dirname, '..');
var NET=require(path.join(R,'shared/net-infer.js'));
exports.load=function(p){
  var raw=JSON.parse(fs.readFileSync(p,'utf8')),W={};
  Object.keys(raw).forEach(function(k){var b=Buffer.from(raw[k].b64,'base64');W[k]=new Float32Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));});
  var base=NET.create(raw);
  function T(w,o,i){var t=new Float32Array(o*i);for(var a=0;a<o;a++)for(var b=0;b<i;b++)t[b*o+a]=w[a*i+b];return t;} // 열 우선
  var nS=540,n1=W['se.0.bias'].length,n2=W['se.2.bias'].length,nA=W['ae.0.bias'].length,nH=W['head.0.bias'].length,nF=75;
  var A1=T(W['se.0.weight'],n1,nS),A2=T(W['se.2.weight'],n2,n1),AE=T(W['ae.0.weight'],nA,nF),H=T(W['head.0.weight'],nH,n2+nA),ho=W['head.2.weight'],hb=W['head.2.bias'][0];
  var b1=new Float32Array(n1),b2=new Float32Array(n2),ba=new Float32Array(nA),hz=new Float32Array(nH),h=new Float32Array(nH);
  function acc(M,rows,x,n,off,out){for(var j=0;j<n;j++){var v=x[j];if(v===0)continue;var c=(j+off)*rows;for(var i=0;i<rows;i++)out[i]+=M[c+i]*v;}}
  function relu(x){for(var i=0;i<x.length;i++)if(x[i]<0)x[i]=0;}
  function logits(r){
    b1.set(W['se.0.bias']);acc(A1,n1,base.encState(r),nS,0,b1);relu(b1);
    b2.set(W['se.2.bias']);acc(A2,n2,b1,n1,0,b2);relu(b2);
    hz.set(W['head.0.bias']);acc(H,nH,b2,n2,0,hz);
    var out=[];
    for(var k=0;k<r.cands.length;k++){
      ba.set(W['ae.0.bias']);acc(AE,nA,base.encAction(r,r.cands[k]),nF,0,ba);relu(ba);
      h.set(hz);acc(H,nH,ba,nA,n2,h);
      var s=hb;for(var i=0;i<nH;i++)if(h[i]>0)s+=ho[i]*h[i];
      out.push(s);
    }
    return out;
  }
  return {base:base,logits:logits,makeRecord:base.makeRecord,valueRecord:base.valueRecord,
    pickRecord:function(r){var l=logits(r),b=0;for(var i=1;i<l.length;i++)if(l[i]>l[b])b=i;return b;},
    probsRecord:base.probsRecord};
};
