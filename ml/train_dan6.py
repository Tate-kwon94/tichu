#!/usr/bin/env python3
"""6단 C — 지금의 작은 망(h64)에서 이어, 5단 탐색의 결론(방문 분포)을 가르친다.
사용: train_dan6.py <gen-dan6-labels 출력 디렉터리> --init shared/weights-playout5.json --out new.json [--mix 0.5] [--temp 1.0] [--epochs 8] [--lr 5e-4]
  목표 분포 = mix·(방문수^(1/temp) 정규화) + (1-mix)·(시작 망의 분포). mix를 낮추면 원래 실력을 더 지킨다.
검증(판 번호 % 10 == 0): 탐색과 같은 수를 고르는 비율, 다른 수를 골랐을 때 탐색 기준 손해(점, 둘 다 30회 이상 방문한 국면만)."""
import argparse, base64, glob, json, os, sys, time
import numpy as np, torch, torch.nn.functional as Fn
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from train_playout import Net, batch, pad, KM, NS, NA

class DS:
    def __init__(s, d):
        pre = sorted(p[:-2] for p in glob.glob(os.path.join(d, "**", "*.k"), recursive=True))
        rd = lambda e, t: np.concatenate([np.fromfile(f"{p}.{e}", dtype=t) for p in pre])
        s.s, s.sn, s.k = rd("s", np.uint16), rd("sn", np.uint8).astype(np.int64), rd("k", np.uint8).astype(np.int64)
        s.a, s.an, s.y = rd("a", np.uint8), rd("an", np.uint8).astype(np.int64), rd("y", np.float32)
        s.pick, s.hum, s.v, s.q, s.rd = rd("pick", np.uint8), rd("hum", np.uint8), rd("v", np.uint32).astype(np.float32), rd("q", np.float32), rd("rd", np.uint32)
        s.so = np.concatenate([[0], np.cumsum(s.sn)]); s.ko = np.concatenate([[0], np.cumsum(s.k)]); s.ao = np.concatenate([[0], np.cumsum(s.an)])
        s.n = len(s.k); assert len(s.v) == len(s.y) == s.ko[-1] == len(s.an) and len(s.s) == s.so[-1] and len(s.a) == s.ao[-1] and len(s.rd) == s.n

def extra(d, ix, b):                      # batch()와 같은 순서로 방문수·평균점수를 편다
    k = d.k[ix]; r = np.repeat(np.arange(len(k)), k); pos = np.arange(k.sum()) - np.repeat(np.cumsum(k) - k, k); ci = d.ko[ix][r] + pos; m = pos < KM; ci = ci[m]
    assert len(ci) == b["C"]
    return pad(b, torch.from_numpy(d.v[ci]), 0.0), pad(b, torch.from_numpy(d.q[ci]), 0.0)

def evaluate(net, d, ix):
    net.eval(); hit = n = 0; reg = []
    with torch.no_grad():
        for i in range(0, len(ix), 8192):
            j = ix[i:i + 8192]; b = batch(d, j, "cpu"); lp = pad(b, net(b), -1e9).argmax(1); v, q = extra(d, j, b); p = v.argmax(1); r = torch.arange(len(j))
            hit += (lp == p).sum().item(); n += len(j); ok = (v[r, lp] >= 30) & (v[r, p] >= 30); reg.append(((q[r, p] - q[r, lp]) * 100)[ok])
    net.train(); reg = torch.cat(reg); return hit / n, reg.mean().item(), len(reg) / n

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("dir"); ap.add_argument("--init", required=True); ap.add_argument("--out", required=True); ap.add_argument("--mix", type=float, default=0.5); ap.add_argument("--temp", type=float, default=1.0)
    ap.add_argument("--epochs", type=int, default=8); ap.add_argument("--bs", type=int, default=1024); ap.add_argument("--lr", type=float, default=5e-4); ap.add_argument("--seed", type=int, default=1); ap.add_argument("--threads", type=int, default=2); a = ap.parse_args()
    torch.set_num_threads(a.threads); torch.manual_seed(a.seed); rng = np.random.default_rng(a.seed); d = DS(a.dir); W = json.load(open(a.init)); H = len(base64.b64decode(W["w"]["b64"])) // 4
    def load():
        n = Net(H, 0)
        for nm, sh in (("S", (NS, H)), ("A", (NA, H)), ("b", (H,)), ("w", (H,))): getattr(n, nm).data = torch.from_numpy(np.frombuffer(base64.b64decode(W[nm]["b64"]), "<f4").reshape(sh).copy())
        return n
    net, ref = load(), load().eval(); va = np.where(d.rd % 10 == 0)[0]; tr = np.where(d.rd % 10 != 0)[0]
    print(f"학습 {len(tr)} / 검증 {len(va)} 결정, 판 {len(np.unique(d.rd))}, H={H}, mix={a.mix} temp={a.temp} lr={a.lr}"); e = evaluate(net, d, va); print(f"  시작 망: 탐색과 일치 {e[0]*100:.1f}% 손해 {e[1]:.2f}점 (비교 가능 {e[2]*100:.0f}%)", flush=True)
    st = a.epochs * max(1, len(tr) // a.bs); opt = torch.optim.Adam(net.parameters(), lr=a.lr); sch = torch.optim.lr_scheduler.OneCycleLR(opt, a.lr, total_steps=st + 1, pct_start=0.1); t0 = time.time()
    for ep in range(a.epochs):
        L = []
        for ix in np.array_split(rng.permutation(tr), max(1, len(tr) // a.bs)):
            b = batch(d, ix, "cpu"); v, _ = extra(d, ix, b); t = v.clamp(min=0) ** (1 / a.temp); t = t / t.sum(1, keepdim=True).clamp(min=1e-9)
            with torch.no_grad(): p0 = Fn.softmax(pad(b, ref(b), -1e9), 1)
            loss = Fn.kl_div(Fn.log_softmax(pad(b, net(b), -1e9), 1), a.mix * t + (1 - a.mix) * p0, reduction="batchmean"); opt.zero_grad(); loss.backward(); opt.step(); sch.step(); L.append(loss.item())
        e = evaluate(net, d, va); print(f"  에폭 {ep+1} 손실 {np.mean(L):.4f} | 탐색과 일치 {e[0]*100:.1f}% 손해 {e[1]:.2f}점 | {time.time()-t0:.0f}s", flush=True)
    net.dump(a.out)
if __name__ == "__main__": main()
