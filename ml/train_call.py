#!/usr/bin/env python3
"""스몰 티츄 선언 망 학습 — gen-call-labels.js의 .bin(rec 37바이트 + 점수차 int16)을 읽어 "지금 부르면 몇 점 나은가"를 맞힌다. 무늬는 매번 섞는다.
사용: train_call.py <dir> [<dir>...] --out net.json [--H 64] [--H2 16] [--epochs 3] [--lr 3e-3] [--threads 4]
검증(파일마다 끝 3%): 망이 여유 m점 넘게 좋다고 할 때만 부르면 결정당 몇 점을 버는가(늘 안 부름 = 0)."""
import argparse, base64, glob, itertools, json, os, subprocess, time
import numpy as np, torch
ap = argparse.ArgumentParser(); ap.add_argument("dirs", nargs="+"); ap.add_argument("--out", required=True); ap.add_argument("--H", type=int, default=64); ap.add_argument("--H2", type=int, default=16)
ap.add_argument("--epochs", type=int, default=3); ap.add_argument("--lr", type=float, default=3e-3); ap.add_argument("--threads", type=int, default=4); ap.add_argument("--bs", type=int, default=4096); ap.add_argument("--wd", type=float, default=1e-3); ap.add_argument("--k", type=float, default=100.)
a = ap.parse_args(); torch.set_num_threads(a.threads); torch.manual_seed(1); rng = np.random.default_rng(1); NB, NF, SZ = 37, 589, 39
tr, va = [], []
for f in sorted(f for d in a.dirs for f in glob.glob(d + "/**/*.bin", recursive=True)):
    x = np.fromfile(f, np.uint8); x = x[: len(x) // SZ * SZ].reshape(-1, SZ); c = int(len(x) * .97); tr.append(x[:c]); va.append(x[c:])
tr, va = np.concatenate(tr), np.concatenate(va)
deck = json.loads(subprocess.check_output(["node", "-e", "console.log(JSON.stringify(require('./shared/tichu-core.js').makeDeck()))"], cwd=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")))
RK = {"T": 10, "J": 11, "Q": 12, "K": 13, "A": 14}; SP = {"MJ", "DG", "PH", "DR"}
rank = np.array([0 if c in SP else RK.get(c[1:], 0) or int(c[1:]) for c in deck]); suit = np.array(["SHDC".index(c[0]) if c not in SP else -1 for c in deck]); at = {(s, r): i for i, (s, r) in enumerate(zip(suit, rank)) if s >= 0}
PM = np.array([[at[(p[suit[i]], rank[i])] if suit[i] >= 0 else i for i in range(56)] + [255] * 200 for p in itertools.permutations(range(4))], np.int64)   # 255(없음)는 그대로
RK56 = np.append(rank, [0] * 200)
def feats(x, aug):                                                  # shared/call-net.js의 feats()와 같은 번호. 빈 칸은 NF(0으로 고정)
    n = len(x); raw = x; x = x.astype(np.int64); p = PM[rng.integers(0, 24, n)] if aug else PM[np.full(n, 0)]; F = np.full((n, 14 + 13 + 6 + 3 + 3 + 3 + 3 + 56), NF, np.int64); o = np.arange(n)[:, None]
    hand = p[o, x[:, :14]]; F[:, :14] = np.where(hand < 56, hand, NF)
    r = RK56[hand]; cnt = np.zeros((n, 15), np.int64); np.add.at(cnt, (np.repeat(np.arange(n), 14), r.ravel()), 1); cnt = cnt[:, 2:]; F[:, 14:27] = np.where(cnt > 0, 56 + np.arange(13) * 4 + cnt - 1, NF)
    ex = p[o, x[:, 14:20]]; F[:, 27:33] = np.where(ex < 56, ex + np.array([108, 164, 220, 276, 332, 388]), NF)
    F[:, 33:36] = 500 + np.arange(3) * 15 + x[:, 27:30]; t = x[:, 30:33].astype(np.int64); F[:, 36:39] = np.where(t > 0, 545 + np.arange(3) * 2 + t - 1, NF)
    F[:, 39] = 551 + x[:, 33]; F[:, 40] = 555 + x[:, 34]; F[:, 41] = 571 + x[:, 35]; h = x[:, 36:37] >> np.arange(3) & 1; F[:, 42:45] = np.where(h > 0, 586 + np.arange(3), NF)
    seen = np.unpackbits(raw[:, 20:27], axis=1, bitorder="little"); F[:, 45:101] = np.where(seen > 0, 444 + p[:, :56], NF)
    return torch.from_numpy(F), torch.from_numpy(np.frombuffer(raw[:, NB:].tobytes(), "<i2").astype(np.float32) / a.k)
class Net(torch.nn.Module):
    def __init__(s): super().__init__(); s.S = torch.nn.EmbeddingBag(NF + 1, a.H, mode="sum", padding_idx=NF); torch.nn.init.normal_(s.S.weight, 0, .05); s.b = torch.nn.Parameter(torch.zeros(a.H)); s.M = torch.nn.Linear(a.H, a.H2); s.w = torch.nn.Linear(a.H2, 1)
    def forward(s, F): return s.w(torch.relu(s.M(torch.relu(s.S(F) + s.b))))[:, 0]
net = Net(); opt = torch.optim.AdamW(net.parameters(), lr=a.lr, weight_decay=a.wd); st = int(a.epochs * (len(tr) // a.bs)); sch = torch.optim.lr_scheduler.OneCycleLR(opt, a.lr, total_steps=st + 1, pct_start=.1)
def ev():
    P, Y = [], []
    with torch.no_grad():
        for i in range(0, len(va), 8192): F, y = feats(va[i:i + 8192], False); P.append(net(F)); Y.append(y)
    p, y = torch.cat(P) * a.k, torch.cat(Y) * a.k; g = lambda m: y * (p > m); s = " ".join(f"m{m}:{g(m).mean():+.2f}({(p > m).float().mean() * 100:.0f}%)" for m in (-15, 0, 15, 30))
    near = (p.abs() < 30); return f"설명한 분산 {(1 - ((p - y) ** 2).mean() / y.var()) * 100:.1f}%, 결정당 {s} ±{g(0).std() / len(y) ** .5:.2f}, 경계 근처 예측 {p[near].mean():+.1f} 실제 {y[near].mean():+.1f}"
print(f"학습 {len(tr)} / 검증 {len(va)} 결정, H={a.H}/{a.H2}", flush=True); t0 = time.time(); k = 0
while k < st:
    for ix in np.array_split(rng.permutation(len(tr)), max(1, len(tr) // a.bs)):
        F, y = feats(tr[ix], True); loss = ((net(F) - y) ** 2).mean(); opt.zero_grad(); loss.backward(); opt.step(); sch.step(); k += 1
        if k % max(1, st // 6) == 0 or k == st: print(f"  {k}/{st}: {ev()} | {time.time() - t0:.0f}s", flush=True)
        if k >= st: break
b64 = lambda t: {"b64": base64.b64encode(t.detach().contiguous().numpy().astype("<f4").tobytes()).decode()}
json.dump({"H": a.H, "H2": a.H2, "k": a.k, "o": net.w.bias.item(), "S": b64(net.S.weight[:NF]), "b": b64(net.b), "M": b64(net.M.weight.T), "c": b64(net.M.bias), "w": b64(net.w.weight[0])}, open(a.out, "w"))
F, _ = feats(va[:5], False); print("확인값", [round(v * a.k, 3) for v in net(F).tolist()]); np.concatenate([va[:5]]).tofile(a.out + ".chk")
