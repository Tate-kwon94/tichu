#!/usr/bin/env python3
"""플레이아웃 소형 정책망 증류 — super3 로짓에 대한 후보군 KL.
특징은 shared/playout-net.js가 뽑은 0/1 색인이라 여기서는 인코딩하지 않는다.
사용: train_playout.py <데이터디렉터리> --out p.json --h 64 [--h2 32] [--epochs 6] [--human 0.0]
  --human λ : 사람 기보(glT)의 '사람이 둔 수'에 대한 교차엔트로피를 λ배로 섞는다(0이면 기보는 super3 라벨로만 사용)
"""
import argparse, base64, json, os, time
import numpy as np, torch, torch.nn as nn, torch.nn.functional as Fn

NS, NA = 477, 175
KM = 24     # 학습 시 후보 상한(초과분은 로짓 상위만) — 평균 4.9개라 거의 안 걸린다

class DS:
    def __init__(s, pre):
        rd = lambda e, t: np.fromfile(f"{pre}.{e}", dtype=t)
        s.s, s.sn, s.k = rd("s", np.uint16), rd("sn", np.uint8).astype(np.int64), rd("k", np.uint8).astype(np.int64)
        s.a, s.an, s.y = rd("a", np.uint8), rd("an", np.uint8).astype(np.int64), rd("y", np.float32)
        s.pick, s.hum = rd("pick", np.uint8), rd("hum", np.uint8)
        s.so = np.concatenate([[0], np.cumsum(s.sn)]); s.ko = np.concatenate([[0], np.cumsum(s.k)]); s.ao = np.concatenate([[0], np.cumsum(s.an)])
        s.n = len(s.k)

def ragged(off, cnt):               # 여러 구간의 색인을 한 번에 편다
    t = cnt.sum(); r = np.repeat(np.arange(len(cnt)), cnt); st = np.repeat(np.cumsum(cnt) - cnt, cnt)
    return off[r] + (np.arange(t) - st), r

def batch(d, ix, dev):
    k = d.k[ix]; ci, cr = ragged(d.ko[ix], k); pos = ci - d.ko[ix][cr]
    if k.max() > KM:
        keep = pos < KM; ci, cr, pos = ci[keep], cr[keep], pos[keep]
    si, sr = ragged(d.so[ix], d.sn[ix]); ai, ar = ragged(d.ao[ci], d.an[ci])
    T = lambda x, t=torch.int64: torch.from_numpy(np.ascontiguousarray(x)).to(t).to(dev)
    sn, an = d.sn[ix], d.an[ci]
    return dict(B=len(ix), C=len(ci), s=T(d.s[si].astype(np.int64)), so=T(np.cumsum(sn) - sn), a=T(d.a[ai].astype(np.int64)), ao=T(np.cumsum(an) - an),
                cr=T(cr), pos=T(pos), y=T(d.y[ci], torch.float32), pick=T(d.pick[ix].astype(np.int64)), hum=T(d.hum[ix].astype(np.int64)))

class Net(nn.Module):
    def __init__(s, H, H2):
        super().__init__()
        s.S = nn.Parameter(torch.randn(NS, H) * 0.05); s.A = nn.Parameter(torch.randn(NA, H) * 0.1); s.b = nn.Parameter(torch.zeros(H))
        s.H2 = H2
        if H2: s.M = nn.Linear(H, H2)
        s.w = nn.Parameter(torch.randn(H2 or H) * 0.1)
    def forward(s, b):
        st = Fn.embedding_bag(b["s"], s.S, b["so"], mode="sum") + s.b
        h = Fn.embedding_bag(b["a"], s.A, b["ao"], mode="sum") + st[b["cr"]]
        h = Fn.relu(h)
        if s.H2: h = Fn.relu(s.M(h))
        return h @ s.w
    def dump(s, p):
        f = lambda t: {"b64": base64.b64encode(t.detach().cpu().numpy().astype("<f4").tobytes()).decode()}
        o = {"S": f(s.S), "A": f(s.A), "b": f(s.b), "w": f(s.w)}
        if s.H2: o["M"] = f(s.M.weight); o["mb"] = f(s.M.bias)
        json.dump(o, open(p, "w"))

def pad(b, v, fill):
    return torch.full((b["B"], KM), fill, device=v.device).index_put((b["cr"], b["pos"]), v)

def evaluate(net, d, dev):
    net.eval(); hit = n = h1 = h2 = hn = 0
    with torch.no_grad():
        for i in range(0, d.n, 8192):
            b = batch(d, np.arange(i, min(d.n, i + 8192)), dev); lp = pad(b, net(b), -1e9).argmax(1); ty = pad(b, b["y"], -1e9).argmax(1)
            hit += (lp == ty).sum().item(); n += b["B"]; m = (b["hum"] == 1) & (b["pick"] < KM)
            hn += m.sum().item(); h1 += ((lp == b["pick"]) & m).sum().item(); h2 += ((ty == b["pick"]) & m).sum().item()
    net.train(); return hit / n, (h1 / hn if hn else 0), (h2 / hn if hn else 0)

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("dir"); ap.add_argument("--out", required=True); ap.add_argument("--h", type=int, default=64)
    ap.add_argument("--h2", type=int, default=0); ap.add_argument("--epochs", type=int, default=6); ap.add_argument("--bs", type=int, default=4096)
    ap.add_argument("--lr", type=float, default=3e-3); ap.add_argument("--human", type=float, default=0.0); ap.add_argument("--files", default="t1,t2,t3,t4,t5")
    ap.add_argument("--seed", type=int, default=1); ap.add_argument("--threads", type=int, default=3); ap.add_argument("--init"); a = ap.parse_args(); torch.set_num_threads(a.threads)
    torch.manual_seed(a.seed); rng = np.random.default_rng(a.seed); dev = "cpu"   # MPS 금지: 배치마다 텐서 크기가 달라 그래프 캐시가 45GB까지 샜다(2026-12-30)
    J = lambda f: os.path.join(a.dir, f); tr = [DS(J(f)) for f in a.files.split(",")]; va = DS(J("val")); gv = DS(J("glV")); gt = DS(J("glT"))
    N = sum(d.n for d in tr); steps = a.epochs * sum(d.n // a.bs for d in tr); net = Net(a.h, a.h2).to(dev)
    opt = torch.optim.Adam(net.parameters(), lr=a.lr); sch = torch.optim.lr_scheduler.OneCycleLR(opt, a.lr, total_steps=steps + 1, pct_start=0.05)
    print(f"학습 {N/1e6:.2f}M 결정, H={a.h} H2={a.h2}, {steps}스텝, {dev}", flush=True); t0 = time.time(); gp = np.empty(0, int)
    for ep in range(a.epochs):
        jobs = [(i, p) for i, d in enumerate(tr) for p in np.array_split(rng.permutation(d.n)[: d.n // a.bs * a.bs], d.n // a.bs)]
        order = rng.permutation(len(jobs)); L = 0.0
        for q, j in enumerate(order):
            i, p = jobs[j]; b = batch(tr[i], p, dev); lo = pad(b, net(b), -1e9); ty = pad(b, b["y"], -1e9)
            loss = Fn.kl_div(Fn.log_softmax(lo, 1), Fn.softmax(ty, 1), reduction="batchmean")
            if len(gp) < 512: gp = np.concatenate([gp, rng.permutation(gt.n)])
            g = batch(gt, gp[:512], dev); gp = gp[512:]; gl = pad(g, net(g), -1e9); gy = pad(g, g["y"], -1e9)
            loss = loss + 0.1 * Fn.kl_div(Fn.log_softmax(gl, 1), Fn.softmax(gy, 1), reduction="batchmean")
            if a.human > 0:
                m = (g["hum"] == 1) & (g["pick"] < KM)
                loss = loss + a.human * Fn.cross_entropy(gl[m], g["pick"][m])
            opt.zero_grad(); loss.backward(); opt.step(); sch.step()
            if q % 200 == 0:
                L = loss.item()
                if ep == 0 and q in (200, 1000): print(f"    {q}스텝 {time.time()-t0:.0f}s 손실 {L:.4f}", flush=True)
        v = evaluate(net, va, dev); h = evaluate(net, gv, dev)
        print(f"  에폭 {ep+1} 손실 {L:.4f} | super3 일치: 자가대전 {v[0]*100:.1f}% 사람판 {h[0]*100:.1f}% | 사람 수 일치: 소형망 {h[1]*100:.1f}% (super3 {h[2]*100:.1f}%) | {time.time()-t0:.0f}s", flush=True)
        net.dump(a.out)
if __name__ == "__main__": main()
