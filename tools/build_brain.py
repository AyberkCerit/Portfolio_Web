#!/usr/bin/env python3
"""Generates js/brain-data.js: a point cloud of a brain surface (numpy only).

Shape: smooth union of ellipsoids (cerebrum, temporal lobes, cerebellum, stem).
Folds: band-pass filtered noise relaxed into a labyrinth (Turing pattern) that
displaces the surface. Points are Poisson-disk sampled.

Layout per point, 7 bytes: x,y,z as 10/11/11 bit (uint32 LE), normal as 2 octahedral
bytes, fold depth 1 byte. Run: python3 tools/build_brain.py
"""
import base64, pathlib, sys
import numpy as np

H = 1 / 58
LO = np.array([-1.0, -1.16, -1.16], np.float32)
HI = np.array([1.0, 0.92, 1.16], np.float32)
rng = np.random.default_rng(20261125)
shape = np.ceil((HI - LO) / H).astype(int) + 1
X, Y, Z = np.meshgrid(*[LO[i] + H * np.arange(shape[i], dtype=np.float32) for i in range(3)], indexing="ij")


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def ell(x, y, z, c, r):
    px, py, pz = (x - c[0]), (y - c[1]), (z - c[2])
    k0 = np.sqrt((px / r[0]) ** 2 + (py / r[1]) ** 2 + (pz / r[2]) ** 2)
    k1 = np.sqrt((px / r[0] ** 2) ** 2 + (py / r[1] ** 2) ** 2 + (pz / r[2] ** 2) ** 2) + 1e-6
    return k0 * (k0 - 1) / k1


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def body():
    ax = np.abs(X)
    taper = 1 + 0.20 * sstep(0.15, 1.0, Z) + 0.10 * sstep(-0.2, -1.0, Z)
    main = ell(ax * taper, Y, Z, (0.05, 0.13, 0.0), (0.70, 0.60, 1.0))
    main = smax(main, -(Y + 0.24 - 0.10 * sstep(0.2, 0.9, Z) + 0.05 * sstep(-0.3, -0.9, Z)), 0.10)
    ty = Y + 0.10 * (Z - 0.1)
    temporal = ell(ax, ty, Z, (0.46, -0.26, 0.12), (0.25, 0.23, 0.56))
    cer = smin(main, temporal, 0.035)
    cer = smax(cer, 0.026 - ax, 0.03)                       # longitudinal fissure
    cbl = ell(ax, Y, Z, (0.25, -0.43, -0.60), (0.36, 0.25, 0.34))
    cbl = smax(cbl, 0.012 - ax, 0.03)
    t = np.clip((-0.30 - Y) / 0.78, 0, 1)
    stem = np.sqrt(X ** 2 + (Z + 0.22 + 0.20 * t) ** 2) - (0.15 - 0.045 * t)
    stem = smax(stem, np.abs(Y + 0.66) - 0.40, 0.05)
    return cer, cbl, stem


def box1(f, r, axis):
    n = 2 * r + 1
    p = np.pad(f, [(r + 1, r) if i == axis else (0, 0) for i in range(3)], mode="edge")
    c = np.cumsum(p, axis=axis, dtype=np.float64)
    hi = np.take(c, range(n, c.shape[axis]), axis=axis)
    lo = np.take(c, range(0, c.shape[axis] - n), axis=axis)
    return ((hi - lo) / n).astype(np.float32)


def blur(f, r):
    for _ in range(2):
        for a in range(3):
            f = box1(f, r, a)
    return f


def folds(mask):
    f = rng.uniform(-1, 1, size=mask.shape).astype(np.float32)
    for _ in range(22):
        f = np.where(mask, np.clip((blur(f, 1) - blur(f, 4)) * 5 + 0.24, -1, 1), -0.2).astype(np.float32)
    return blur(f, 1)


def tri(vol, p):
    g = (p - LO) / H
    i = np.clip(np.floor(g).astype(int), 0, shape - 2)
    f = (g - i).astype(np.float32)
    out = np.zeros(len(p), np.float32)
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = np.abs(1 - dx - f[:, 0]) * np.abs(1 - dy - f[:, 1]) * np.abs(1 - dz - f[:, 2])
                out += w * vol[i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz]
    return out


def grad(vol, p, e=H):
    g = np.stack([tri(vol, p + d) - tri(vol, p - d) for d in np.eye(3, dtype=np.float32) * e], 1)
    return g


def main(target=24000):
    cer, cbl, stem = body()
    sdf0 = np.minimum(np.minimum(cer, cbl), stem)
    g = folds(np.abs(cer) < 0.16)
    stri = np.sin((Y + 0.10 * np.abs(X)) * 78.0)            # cerebellum: fine horizontal leaves
    cer_d = smax(cer - 0.036 * (g - 0.2), 0.034 - np.abs(X), 0.02)   # keep the fissure open
    cbl_d = cbl - 0.014 * stri
    sdf = np.minimum(np.minimum(cer_d, cbl_d), stem)
    part_c = (cer_d <= np.minimum(cbl_d, stem) + 1e-4)
    part_b = (cbl_d < np.minimum(cer_d, stem))
    fold = np.where(part_c, g, np.where(part_b, stri * 0.45, 0.1)).astype(np.float32)

    idx = np.argwhere(np.abs(sdf) < H * 1.2)
    p = LO + H * (idx[rng.integers(0, len(idx), 900000)] + rng.uniform(-0.5, 0.5, (900000, 3)))
    p = p.astype(np.float32)
    for _ in range(5):
        d = tri(sdf, p)
        n = grad(sdf, p)
        n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-6
        p = np.clip(p - n * np.clip(d, -H, H)[:, None], LO + H * 2, HI - H * 2)
    ok = np.abs(tri(sdf, p)) < H * 0.35
    p = p[ok]
    # Poisson-disk elimination on a hash grid
    def poisson(r):
        cell = r
        keys = np.floor((p - LO) / cell).astype(int)
        grid, keep = {}, []
        r2 = r * r
        nb = [(a, b, c) for a in (-1, 0, 1) for b in (-1, 0, 1) for c in (-1, 0, 1)]
        pl = p.tolist(); kl = keys.tolist()
        for i in range(len(pl)):
            k = kl[i]; q = pl[i]; bad = False
            for a, b, c in nb:
                for j in grid.get((k[0] + a, k[1] + b, k[2] + c), ()):
                    w = pl[j]
                    if (w[0]-q[0])**2 + (w[1]-q[1])**2 + (w[2]-q[2])**2 < r2:
                        bad = True; break
                if bad: break
            if not bad:
                grid.setdefault(tuple(k), []).append(i); keep.append(i)
        return keep
    r = 0.0125
    for _ in range(3):
        keep = poisson(r)
        print("r", r, "n", len(keep))
        if abs(len(keep) - target) < target * 0.03: break
        r *= (len(keep) / target) ** 0.5
    keep = np.array(keep)
    keep = keep[rng.permutation(len(keep))]
    p = p[keep]
    n = grad(sdf, p, H * 1.0)
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-6
    f = tri(fold, p)
    # pack
    q = np.clip((p - LO) / (HI - LO), 0, 1)
    u = (np.round(q[:, 0] * 1023).astype(np.uint32) | (np.round(q[:, 1] * 2047).astype(np.uint32) << 10)
         | (np.round(q[:, 2] * 2047).astype(np.uint32) << 21))
    s = np.abs(n).sum(1, keepdims=True)
    o = n / s
    ox, oy = o[:, 0].copy(), o[:, 1].copy()
    neg = o[:, 2] < 0
    ox[neg] = (1 - np.abs(o[neg, 1])) * np.where(o[neg, 0] >= 0, 1, -1)
    oy[neg] = (1 - np.abs(o[neg, 0])) * np.where(o[neg, 1] >= 0, 1, -1)
    rec = np.zeros((len(p), 7), np.uint8)
    rec[:, :4] = u.view(np.uint8).reshape(-1, 4)
    rec[:, 4] = np.round((ox * 0.5 + 0.5) * 255)
    rec[:, 5] = np.round((oy * 0.5 + 0.5) * 255)
    rec[:, 6] = np.clip(np.round((f * 0.5 + 0.5) * 255), 0, 255)
    out = pathlib.Path(__file__).resolve().parent.parent / "js" / "brain-data.js"
    b64 = base64.b64encode(rec.tobytes()).decode()
    out.write_text("/* generated by tools/build_brain.py */\nwindow.BRAIN={n:%d,lo:[%s],hi:[%s],d:\"%s\"};\n" % (
        len(p), ",".join("%.3f" % v for v in LO), ",".join("%.3f" % v for v in HI), b64))
    print("points", len(p), "bytes", out.stat().st_size)
    if len(sys.argv) > 1:                                   # quick preview
        from PIL import Image
        ims = []
        for yaw in (0, 0.7, 1.57, 2.6):
            c, s_ = np.cos(yaw), np.sin(yaw)
            R = np.array([[c, 0, s_], [0, 1, 0], [-s_, 0, c]]); t = 0.25
            R = np.array([[1, 0, 0], [0, np.cos(t), -np.sin(t)], [0, np.sin(t), np.cos(t)]]) @ R
            v, m = p @ R.T, n @ R.T
            W = 360; img = np.zeros((W, W)); z = np.full((W, W), -9.0)
            sh = np.clip(m @ np.array([-0.4, 0.6, 0.68]), 0, 1) * 0.8 + 0.15
            sh *= np.clip((f + 0.45) / 0.7, 0.1, 1)
            sh = np.where(m[:, 2] > 0, sh, 0)
            for (a, b, d_), l in zip(v, sh):
                i, j = int(W / 2 + a * 150), int(W / 2 - b * 150)
                for di in (0, 1):
                    for dj in (0, 1):
                        if 0 <= j + dj < W and 0 <= i + di < W and d_ > z[j + dj, i + di]:
                            z[j + dj, i + di] = d_; img[j + dj, i + di] = l
            ims.append(img)
        Image.fromarray((np.hstack(ims) * 255).astype(np.uint8)).save(sys.argv[1])


main()
