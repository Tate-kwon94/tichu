#!/usr/bin/env python3
"""교환 망 학습 — gen-exch-labels.js의 .bin을 읽어 "후보 평균보다 몇 점 나은가"를 맞힌다. 무늬는 매번 섞는다.
레코드는 gen-exch-mix.js(사람 자리 비트 있음, 기본)와 gen-exch-labels.js(--old: 비트 없음, 280칸 망) 두 가지.
사용: train_exch_net.py <dir> [<dir>...] --out net.json [--H 96] [--H2 24] [--epochs 12] [--lr 2e-3] [--threads 1] [--K 14]
검증(파일마다 끝 5%): 맞힌 비율이 아니라 "망이 고른 후보의 실제 점수 − 기본(지금) 교환의 점수"를 본다."""
import argparse, base64, glob, json, time
import numpy as np, torch
ap = argparse.ArgumentParser(); ap.add_argument("dirs", nargs="+"); ap.add_argument("--out", required=True); ap.add_argument("--H", type=int, default=96); ap.add_argument("--H2", type=int, default=24)
ap.add_argument("--epochs", type=int, default=12); ap.add_argument("--lr", type=float, default=2e-3); ap.add_argument("--threads", type=int, default=1); ap.add_argument("--K", type=int, default=14); ap.add_argument("--bs", type=int, default=512); ap.add_argument("--wd", type=float, default=1e-4); ap.add_argument("--old", action="store_true"); ap.add_argument("--nohum", action="store_true", help="비트를 지우고 배운다(비교용)")
a = ap.parse_args(); torch.set_num_threads(a.threads); torch.manual_seed(1); rng = np.random.default_rng(1); K = a.K; HD = 18 if a.old else 19; NF = 280 if a.old else 283; SZ = HD + K * 7
tr, va = [], []
for f in sorted(f for d in a.dirs for f in glob.glob(d + "/**/*.bin", recursive=True)):
    x = np.fromfile(f, np.uint8); x = x[: len(x) // SZ * SZ].reshape(-1, SZ); c = int(len(x) * .95); tr.append(x[:c]); va.append(x[c:])
tr, va = np.concatenate(tr), np.concatenate(va)
import subprocess, os
deck = json.loads(subprocess.check_output(["node", "-e", "console.log(JSON.stringify(require('./shared/tichu-core.js').makeDeck()))"], cwd=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")))
RK = {"T": 10, "J": 11, "Q": 12, "K": 13, "A": 14}; SP = {"MJ", "DG", "PH", "DR"}
rank = np.array([0 if c in SP else RK.get(c[1:], 0) or int(c[1:]) for c in deck]); suit = np.array(["SHDC".index(c[0]) if c not in SP else -1 for c in deck])
at = {(s, r): i for i, (s, r) in enumerate(zip(suit, rank)) if s >= 0}
perms = [p for p in __import__("itertools").permutations(range(4))]; PM = np.array([[at[(p[suit[i]], rank[i])] if suit[i] >= 0 else i for i in range(56)] for p in perms])
RKt = torch.from_numpy(rank)
def feats(x, aug):
    n = len(x); hand, gr, cs = x[:, :14].astype(np.int64), x[:, 14:18].astype(np.float32), x[:, HD:HD + 3 * K].reshape(n, K, 3).astype(np.int64)
    y = np.frombuffer(x[:, HD + 3 * K:].tobytes(), "<f4").reshape(n, K).copy()
    if aug: p = PM[rng.integers(0, 24, n)]; hand = np.take_along_axis(p, hand, 1); cs = np.take_along_axis(p, cs.reshape(n, -1), 1).reshape(n, K, 3)
    hand, cs = torch.from_numpy(hand), torch.from_numpy(cs); F = torch.zeros(n, K, NF); h = torch.zeros(n, 56).scatter_(1, hand, 1.0)
    left = h[:, None].expand(n, K, 56).clone().scatter_(2, cs, 0.0); F[:, :, :56] = left
    cnt = torch.zeros(n, K, 15).index_add_(2, RKt, left)[:, :, 2:].long(); F[:, :, 56:108] = torch.nn.functional.one_hot(cnt, 5)[..., 1:].reshape(n, K, 52).float()
    for j, o in enumerate((108, 164, 220)): F[:, :, o:o + 56].scatter_(2, cs[:, :, j:j + 1], 1.0)
    F[:, :, 276:280] = torch.from_numpy(gr)[:, None]
    if not a.old and not a.nohum: F[:, :, 280:283] = torch.from_numpy((x[:, 18:19] >> np.arange(3) & 1).astype(np.float32))[:, None]
    return F, torch.from_numpy(y)
net = torch.nn.Sequential(torch.nn.Linear(NF, a.H), torch.nn.ReLU(), torch.nn.Linear(a.H, a.H2), torch.nn.ReLU(), torch.nn.Linear(a.H2, 1, bias=False))
opt = torch.optim.AdamW(net.parameters(), lr=a.lr, weight_decay=a.wd); st = a.epochs * (len(tr) // a.bs); sch = torch.optim.lr_scheduler.OneCycleLR(opt, a.lr, total_steps=st + 1, pct_start=.1)
def ev():
    g, l0, l1 = [], 0., 0.
    with torch.no_grad():
        for i in range(0, len(va), 4096):
            F, y = feats(va[i:i + 4096], False); o = net(F)[..., 0]; o = o - o.mean(1, keepdim=True); g.append(y.gather(1, o.argmax(1, keepdim=True))[:, 0] - y[:, 0]); l0 += (y ** 2).sum().item(); l1 += ((y / 50 - o) ** 2).sum().item() * 2500
    g = torch.cat(g); return g.mean().item(), (g.std() / len(g) ** .5).item(), 1 - l1 / l0
print(f"학습 {len(tr)} / 검증 {len(va)} 손패, H={a.H}/{a.H2}", flush=True); t0 = time.time()
for ep in range(a.epochs):
    for ix in np.array_split(rng.permutation(len(tr)), len(tr) // a.bs):
        F, y = feats(tr[ix], True); o = net(F)[..., 0]; loss = ((o - o.mean(1, keepdim=True) - y / 50) ** 2).mean(); opt.zero_grad(); loss.backward(); opt.step(); sch.step()
    e = ev(); print(f"  에폭 {ep + 1}: 망이 고른 것 − 지금 교환 = {e[0]:+.2f} ± {e[1]:.2f}점, 설명한 분산 {e[2] * 100:.1f}% | {time.time() - t0:.0f}s", flush=True)
b64 = lambda t: {"b64": base64.b64encode(t.detach().numpy().astype("<f4").tobytes()).decode()}
json.dump({"H": a.H, "H2": a.H2, "S": b64(net[0].weight.T.contiguous()), "b": b64(net[0].bias), "M": b64(net[2].weight.T.contiguous()), "c": b64(net[2].bias), "w": b64(net[4].weight[0])}, open(a.out, "w"))
F, _ = feats(va[:3], False); o = net(F)[..., 0]; json.dump({"rec": [[int(v) for v in r[:HD + 3 * K]] for r in va[:3]], "y": o.tolist()}, open(a.out + ".chk", "w"))
