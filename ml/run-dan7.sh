#!/usr/bin/env bash
# 7단 재료 측정 한 조각 (GitHub Actions). 사용: bash ml/run-dan7.sh <time|bias|call|labels> <조각 번호>
set -u; K=$1; I=$2; P=$(nproc); mkdir -p out; T=ml/standin/super3_A.json
G=dog,crn,net=ml/nets6/g5_2k.json,c=2,prior=1,fxn=ml/nets6/x12.json,ft,both
m() { node ml/match-partner.js "$1" $T none "$2" "$3" "$4" "$5" "$6" "$G$7"; }
for p in $(seq 0 $((P-1))); do s=$(( I * 10000 + p * 1000 ))
  case $K in
    time)   m bots 3800 $((181000000 + s)) $(( (60 + P - 1) / P )) 9000 out/time_${I}_$p.jsonl ,msH=380 & ;;      # 생각 시간 10배의 값
    bias)   m bots 380 $((182000000 + s)) $(( (200 + P - 1) / P )) 9000 out/bias_${I}_$p.jsonl ,db=1 & ;;          # 티츄 부른 사람은 패가 좋다고 상상
    call)   mkdir -p out/c0 out/c1 out/c2 out/c3                                                                    # 선언의 운 지우기(상상 1,024판), 여유 15·0·30, 사람 대역 옆
            case $((p % 4)) in
              0) m bots 380 $((183000000 + s)) 9999 2700 out/c0/${I}_$p.jsonl ,raw,ftn=1024 & ;;
              1) m bots 380 $((183000000 + s - 1000)) 9999 2700 out/c1/${I}_$p.jsonl ,raw,ftn=1024,ftm=0 & ;;
              2) m bots 380 $((183000000 + s - 2000)) 9999 2700 out/c2/${I}_$p.jsonl ,raw,ftn=1024,ftm=30 & ;;
              3) m 2v2 380 $((183500000 + s)) 9999 2700 out/c3/${I}_$p.jsonl ,raw,ftn=1024 & ;;
            esac ;;
    labels) node ml/gen-dan6-labels.js 3800 $((184000000 + s)) 25 19800 out/s${I}_$p ml/nets6/g5_2k.json 2 1 ml/nets6/x12.json > out/s${I}_$p.log 2>&1 & ;;
  esac
done; wait; cat out/*.log 2>/dev/null; true
