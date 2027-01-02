#!/usr/bin/env bash
# 7단 재료 측정 2차, 한 조각 (GitHub Actions). 사용: bash ml/run-dan7.sh <marg|margs|biass|g6s|all3b|all3s> <조각 번호> [초]
# 1차(시드 1.81~1.84억, 커밋 fb04019): 생각 시간 10배 +7.7, 부른 사람 상상 +4.9, 선언 1,024판 여유 0/15/30 = -2.0/+2.2/+4.9
set -u; K=$1; I=$2; L=${3:-}; P=$(nproc); [ "$P" -gt 4 ] && P=4; mkdir -p out; T=ml/standin/super3_A.json
G=dog,crn,net=ml/nets6/g5_2k.json,c=2,prior=1,fxn=ml/nets6/x12.json,ft,both
m() { node ml/match-partner.js "$1" $T none "$2" "$3" "$4" "$5" "$6" "$7"; }
arms=(1024:30 1024:45 1024:60 1024:80 64:30 64:45 64:60 64:80)
for p in $(seq 0 $((P-1))); do j=$(( I * 4 + p )); s=$(( I * 10000 + p * 1000 ))
  case $K in
    marg)  a=${arms[$((j % 8))]}; d=out/b_${a/:/_}; mkdir -p $d                                                    # 여유 점수 고르기(봇 넷). 갈래끼리 같은 딜
           m bots 380 $((186000000 + j / 8 * 40000)) 39999 ${L:-3300} $d/$j.jsonl $G,raw,ftn=${a%:*},ftm=${a#*:} & ;;
    margs) b=(1024:30 1024:45 64:30 64:45); a=${b[$p]}; d=out/s_${a/:/_}; mkdir -p $d                               # 사람 대역 옆에서도 이득인가
           m 2v2 380 $((187000000 + I * 40000)) 39999 ${L:-1800} $d/$j.jsonl $G,raw,ftn=${a%:*},ftm=${a#*:} & ;;
    biass) mkdir -p out/biass; m 2v2 380 $((188000000 + s)) 75 ${L:-9000} out/biass/$j.jsonl $G,db=1 & ;;           # 부른 사람 상상, 사람 대역 옆
    g6s)   mkdir -p out/g6s; m bots 380 $((189000000 + s)) 50 ${L:-9000} out/g6s/$j.jsonl ${G/g5_2k/g6_1k},netH=ml/nets6/g5_2k.json & ;;  # 6세대 망, 탐색까지
    # 3차: 세 재료를 합친 후보(6세대 망 + 부른 사람 상상 + 선언 1,024판·여유 30) 대 6단. 0.38초 = 실서버의 3.8초
    all3b) mkdir -p out/all3b; m bots 380 $((190000000 + s)) 50 ${L:-9000} out/all3b/$j.jsonl ${G/g5_2k/g6_1k},netH=ml/nets6/g5_2k.json,db=1,ftn=1024,ftm=30 & ;;
    all3s) mkdir -p out/all3s; m 2v2 380 $((191000000 + s)) 100 ${L:-9000} out/all3s/$j.jsonl ${G/g5_2k/g6_1k},netH=ml/nets6/g5_2k.json,db=1,ftn=1024,ftm=30 & ;;
    # 4차: 선언 망 — 정답(봇끼리 갈라 둔 판) → 학습을 3번 되풀이한 뒤 6단과 대결. 앞 1만 딜은 2차의 갈래와 같은 딜
    lab1)  node ml/gen-call-labels.js ml/nets6/g6_1k.json $((200000000 + j * 100000)) ${L:-360} out/l$j.bin & ;;
    lab2)  node ml/gen-call-labels.js ml/nets6/g6_1k.json $((210000000 + j * 100000)) ${L:-360} out/l$j.bin net/k1.json & ;;
    lab3)  node ml/gen-call-labels.js ml/nets6/g6_1k.json $((220000000 + j * 100000)) ${L:-360} out/l$j.bin net/k2.json & ;;
    callb) b=(k1:0 k2:0 k3:0 k3:15); a=${b[$p]}; d=out/b_${a/:/_}; mkdir -p $d
           m bots 380 $((186000000 + I % 10 * 40000 + I / 10 * 20000)) 19999 ${L:-2400} $d/$j.jsonl $G,raw,ctn=net/${a%:*}.json,ctm=${a#*:} & ;;
    calls) b=(k1:0 k2:0 k3:0 k3:15); a=${b[$p]}; d=out/s_${a/:/_}; mkdir -p $d
           m 2v2 380 $((187000000 + I * 40000)) 39999 ${L:-2400} $d/$j.jsonl $G,raw,ctn=net/${a%:*}.json,ctm=${a#*:} & ;;
    # 5차: 시합과 같은 대역으로 만든 정답(lab4)과, 같은 선언 순간을 모든 방법으로 채점한 표(mix)
    lab4)  node ml/gen-call-labels.js ml/nets6/g6_1k.json $((230000000 + j * 100000)) ${L:-900} out/l$j.bin ml/nets6/k3.json sup & ;;
    mix)   node ml/gen-call-labels.js ml/nets6/g6_1k.json $((240000000 + j * 100000)) ${L:-2400} out/m$j.bin ml/nets6/k3.json sup,mix & ;;
    # 6차 = 최종 시험: 6세대 망 + 부른 사람 상상 + 선언(망 k4와 64판 상상을 섞음) 대 6단. 새 시드, 합격선은 돌리기 전에 정했다
    fb|fs|fv|fb3|fs3|fv3)
           case $K in fb) x="bots 380" n=50 z=250;; fs) x="2v2 380" n=200 z=251;; fv) x="3v1 380" n=300 z=255;; fb3) x="bots 3800" n=40 z=254;; fs3) x="2v2 3800" n=100 z=253;; fv3) x="3v1 3800" n=100 z=252;; esac
           mkdir -p out/$K; m $x $((z * 1000000 + s)) $n ${L:-19500} out/$K/$j.jsonl ${G/g5_2k/g6_1k},netH=ml/nets6/g5_2k.json,db=1,ctn=ml/nets6/k4.json,ctb=-5.95:0.70:0.30 & ;;
    # 7차: 교환 망과 카드 망을 사람 대역과 섞어 가르치기(seatmix.js). 시합은 양쪽 모두 7단 후보(sym)이고 그 재료만 다르다. 탐색 없는 빠른 시합, 갈래끼리 같은 딜
    xlab)  node ml/gen-exch-mix.js ml/nets6/g6_1k.json ml/nets6/x12.json ml/nets6/k4.json $((260000000 + j * 10000)) ${L:-3600} out/x$j.bin & ;;
    glab)  node ml/gen-dan6-labels.js 3800 $((261000000 + s)) 150 ${L:-16000} out/g$j ml/nets6/g6_1k.json 2 1 ml/nets6/x12.json ml/nets6/k4.json > out/g$j.log 2>&1 & ;;
    xraw)  b=(net/x3s.json net/x3b.json net/x3n.json ml/nets6/x12.json); a=${b[$p]}; w=(s:2v2 h:2v2 b:bots v:3v1); w=${w[$((I % 4))]}; d=out/x_${w%:*}_$(basename $a .json); mkdir -p $d; o=; [ "${w%:*}" = h ] && o=,tnet=ml/nets6/g5_2k.json; X=${G/g5_2k/g6_1k}; X=${X/ml\/nets6\/x12.json/$a}
           m ${w#*:} 380 $((262000000 + I * 100000)) 99999 ${L:-2400} $d/$j.jsonl $X,sym,db=1,ctn=ml/nets6/k4.json,ctb=-5.95:0.70:0.30,raw,fxnH=ml/nets6/x12.json$o & ;;
    graw)  b=(g7m g7o g7m g7o); a=${b[$p]}; w=(s:2v2 h:2v2 b:bots v:3v1); w=${w[$((I % 4))]}; d=out/g_${w%:*}_$a; mkdir -p $d; o=; [ "${w%:*}" = h ] && o=,tnet=ml/nets6/g5_2k.json
           m ${w#*:} 380 $((265000000 + I * 100000 + p / 2 * 50000)) 49999 ${L:-1800} $d/$j.jsonl ${G/ml\/nets6\/g5_2k/net\/$a},netH=ml/nets6/g6_1k.json,sym,db=1,ctn=ml/nets6/k4.json,ctb=-5.95:0.70:0.30,raw$o & ;;
    # 8차: 7차에서 고른 교환 망 x3b·카드 망 g7m을 7단 후보에 합쳐 탐색까지 넣고 6단과 대결(0.38초 = 실서버 속도). 합격선은 돌리기 전에 정했다
    # cs 시합용 대역 옆 | ch 강한 대역 옆 | cb 봇 넷 | cv 사람 셋+봇 | xh 강한 대역 옆에서 교환 망만 x3b 대 x12(나머지는 양쪽 다 새 후보)
    # 9차 = 최종 시험(새 시드, 3.8초): cs3|ch3|cb3|cv3. 합격선은 8차와 같다. 8차의 이득이 합격선의 두 배라 판 수는 지난 최종 시험의 절반
    cs|ch|cb|cv|xh|cs3|ch3|cb3|cv3)
           o=; N=${G/g5_2k/g7m}; N=${N/x12/x3b},fxnH=ml/nets6/x12.json,db=1,ctn=ml/nets6/k4.json,ctb=-5.95:0.70:0.30
           case $K in cs) x="2v2 380" n=200 z=280;; ch) x="2v2 380" n=200 z=281 o=,tnet=ml/nets6/g5_2k.json;; cb) x="bots 380" n=50 z=282;; cv) x="3v1 380" n=300 z=283;; xh) x="2v2 380" n=200 z=284 o=,tnet=ml/nets6/g5_2k.json;;
                      cs3) x="2v2 3800" n=50 z=288;; ch3) x="2v2 3800" n=50 z=289 o=,tnet=ml/nets6/g5_2k.json;; cb3) x="bots 3800" n=20 z=290;; cv3) x="3v1 3800" n=60 z=291;; esac
           [ $K = xh ] && o=$o,sym || o=$o,netH=ml/nets6/g5_2k.json
           mkdir -p out/$K; m $x $((z * 1000000 + s)) $n ${L:-19500} out/$K/$j.jsonl $N$o & ;;
  esac
done; wait; true
