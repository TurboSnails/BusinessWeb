# 冻结记录（alt）

冻结时间：2026-12-22 19:19:52 +0400。此前没有打开过任何旧实现、旧 results、RESULTS、README 或 LEDGER。

## 冻结前已经知道的旧数字（如实披露）

- 允许读的 SPEC / CLARIFY 里写着旧结果：L-093 C1 12.40%/−22.53%、C2 不计息 10.19%；X4 15.90%/−22.97%，更正后 B 19.30%/−26.52%、C 20.11%/−26.40%。
- 在 factorlab 各轮文件里搜字段名时，看到几条旧 t 值（R4 的 turnover_vol_20d、high_52w；R10 第四关 t 3.28），没看到年化或回撤。
- 查看 L-135 输入文件末尾时，屏幕上出现了 2026-12-01 至 12-04 的沪深 300 收盘价。代码截到 2026-11-30，这几天没有进入任何计算。

以上都没有用来改规则或参数。

## 冻结前定下的口径

- 转债：剔除条件用公告当时可知的信息（原规则按事后的最后交易日剔除，放在 extra 对照）；计付息；现金 1.5%。
- BTC：主口径单边 0.10%、空仓拿国库券；规则原文的分期费用、现金 0 放在 extra。
- RSRS：主口径次日开盘成交；规则原文的次日收盘放在 extra。
- 首次建仓都计成本。
- A 股因子止于 2023-10-31，港股因子止于 2023-09-29，风格轮动止于 2023-10；锁箱段未读。

## 可重现性

`sh run_all.sh` 全量重跑过两次，results.json 与 series/ 的哈希都和首次相同。手工核对 61 项（29 + 8 + 24）全部一致；引擎已知答案测试通过。

## SHA-256

```
a8f61e5cd7edee80a66723a27534663078cd666b2140efe5f1ab4f54c9a8eee5  ./VERIFY.md
1eeb4b606f9b3ea33c9a024dfcf0d450ddc9a0f6093185e35beb2d9ae25651ae  ./build_results.py
85d56de16d301697d44b24e76dcd71f8014b255fbc60ef9ccff34d81aa35b5c8  ./cb.py
a080cfdee1216d467e9bfa94d89ad75b157e1769b98e832cf9a70bddbe6018fa  ./inputs/cb-redemption-notices.json
042cc8f6b52f27fa0adddd8c3eb68535ac498261ffbb1e8d66a103e84b853c26  ./lib.py
de22e6229f760eee91c42b1a00b187de88b11caa24a772908a188f4441d86f41  ./results.json
afd7b13fac6127ca9d2d6e16b937b32ddff745ec862b2a9a025510e22f953cb5  ./run_all.sh
ce14e6b0de47a56f0e5adc530899391c8d8890fea2dc121a210ac0d29ec413bc  ./s1_cbond.py
519ccc49bf8a95f6137efab2a7c0a482839c3933251b5bc0041c8279402a8494  ./s1b_capacity.py
6baf86299f6a8ed8664f190e71be12ad33a627c995b21297db5ae6aab8ea7794  ./s2_hk.py
a5e9a8b4f4f432b9109e2d26faad00c720a4cef9a41cea2606510984cb5388f7  ./s3_crypto.py
2cdc694418bf3d0e545ef0ddb5da5e48e8816deb491847a82ff0c42aa2c52405  ./s4_style.py
f218b53b931ecff20865554072adabcf7e8a02f00c0a076ccf1e86c34ed96dfc  ./s5_sim.py
9c3225f474c3066b0261356eb627506d62e279b90bd45215aa4d026f0fa5c81d  ./s6_cntiming.py
a8dc7affeaa0b41ca2b8fb47149b051ae0d55ad85aa58f37c9740485943cbb18  ./s7_factor.py
a09bbc9074b494748fa2af651878c44349b5a01155edf670d8649f9b4438d84a  ./s7_load.py
b4e626c51ceb4a8bca23d3188d29efb00212aa1a871af7b1bcb92b09144722be  ./series/L-039_K1-2012.csv
b0999ab64556edd53f1334a3605e81a4c602be141ac121c410914d2da54c99e9  ./series/L-039_K1-2018.csv
cc04c3cd0c81d3aa92358ca60ba1051c6659f61e0b736608fba1c680d811ae86  ./series/L-039_K1-all.csv
d0757522878e14eb62249e27114458e4ea13b995b9105105578ac79aa6f637eb  ./series/L-042_R1-dxus.csv
01643abf8f621bfb44f364fd5b20aa116eac081e0e9539fae53857a5cdceacbd  ./series/L-042_R1-em.csv
4d0b88248efd265720184c9e7f69bc81f76cd47737412135e9fae2c61622b167  ./series/L-042_R1-us.csv
20ef582f5c1abae3f15c83fff9f0c51c9d4640d1f4f8eb778de30bb6525ff59e  ./series/L-042_R2-dxus.csv
db029bf64fd4d0a75fbcd83631c33b28dcfb6a4e4abfaac4eb20f9586439f6f2  ./series/L-042_R2-em.csv
120b73ed04f9d1344a0b6d804d4edb2f7085d725eecbd90c9be98002c6b743a8  ./series/L-042_R2-us.csv
845c61d7cd5c73f1af3c8067455ba9a5781b5442c29951a017d3bce487e85285  ./series/L-043_cn_multi4-cap.csv
b9678088b418cb7e07202e346964b4ebe7028686c0c84d4249c61d76659fd56b  ./series/L-043_cn_multi4-ew.csv
146f16a207b715bcd3f3acc893f9f9c27962a7627114f0f72ec21d7601a0d20b  ./series/L-045_hk_vqs52-cap.csv
3e286fcacb709c4613458bc308498b977c56a6fb9217a7a3be2c7694bca8b99e  ./series/L-045_hk_vqs52-ew.csv
c838665977d368b2d87b9b6ac2968fd7d3f0d3736281b8cb0573b616d0c6aa93  ./series/L-093_C1.csv
a22c17e71e0038c6f3307088bbe36ac5961b8337822cd45f371d7fa2e2f38b80  ./series/L-093_C2.csv
b4a2136a908ca46801aecbf85471ef2439daec5f65642c2f870c734478e70ab3  ./series/L-098_C1.csv
8bb3575f04aba1ad925344fa3e7d9f19a71331244eb0aea6ab482c52229771e7  ./series/L-098_C2.csv
b8bbf6fa62bfd684fadc9ae24a9b759be545baa6b49dbf283f636ce9ed834034  ./series/L-131_C1.csv
a841555c2a92a93f2d7fba081779983d893bc11f16a40bb5ed0a6d0bdbf55704  ./series/L-131_C2.csv
defc83b3654f473b66a544a3698aa4ea848a52d0ae8963d3c64b8e3503b2e95e  ./series/L-135_C1.csv
8f0ff2710d747b6d85f71ed82bc7ee3975a01e29319685bbbc9acd95fc4622c1  ./series/L-135_C2.csv
20e5af41dc873408e8dc4f4f9e6db82afce760a867a9773fc91c56650fb17c6a  ./series/L-137_X4.csv
653bf27445b7fdbd4dc262ba11e126d27025f1995b4619632cd0651614ca0bde  ./test_engine.py
442feda714039349d0436993f54eacc4b4dbbf36a932b236a3be1cda740fcc6b  ./verify.py
d5a5c85c40c3a78530ff5d65fbf1750a0f9491775d5e595190bd773192d3decf  ./verify2.py
8295377d0320fa3637af473895b7f67c31c34c76db0c6902ca7788341eddd881  ./verify_factor.py
```

许可序列（不入库）与运行输入：

```
1e943e2212ee7ee99c78b2bbb0744f050f628b07f72970e01d69cf05c9de2cda  /private/tmp/bwrb/series/L-077_K1.csv
88cfca68c722699ccf37530c50c37ff53f3871d55c35c073a18be822467f2ca0  /private/tmp/bwrb/series/L-077_K2-ETF.csv
733297d84dc85f33cf9be81267ce4659ecfa29f457a88b34c7d3e7c470570637  /private/tmp/bwrb/series/L-077_K2.csv
c03aaab9d502dedadffb2da5452b4980be9a17988a260905844bd82ffcddd8c2  /private/tmp/bwrb/series/L-078_E1.csv
de8613d5611479c5eee46998492252c98fe55aef585317c64a930916a32375c3  /private/tmp/bwrb/series/L-078_R2-live2021.csv
49e1db42a12d9e6a367b444f502f749aff556d50e8f017f64e333fd1ac509d9b  /private/tmp/bwrb/series/L-078_R2-nosustain.csv
2f97792cbe0cb6cf9777b42486816e83fd30d84af83677cb88a90591468fbfac  /private/tmp/bwrb/series/L-078_R2.csv
9690a6e63e05bf142dccdae36e07c224ad1ca6931b4271aa71225857dd056426  /private/tmp/bwrb/series/L-104+133_EW30.csv
2a3d4f6dfa3e44b4ea9115ba43bc3278b538079e5533d812fee4a78342bfc1e6  /private/tmp/bwrb/series/L-104_EW20.csv
46a4cfa4a46160f02f95f93cf2974f0cfed5a3c948a078311a22cd3418388b03  /private/tmp/bwrb/series/L-133_EW10.csv
516a4e797c65b3e3d0ba6ae10c89853cd8aa6c42e77a7ace5b04a4a7a5cc7b9f  /private/tmp/bwrb/alt/cn_px.npz
83af821b44f086afe174b53dc4edaf0cbb497b1849870cd9e576835677e0419e  /private/tmp/bwrb/alt/hk_px.npz
0a3f9ccbedb1cb0776b4736d2cee41a33f949ef089910c84bc806af7bc780f07  raw/sina（548 个文件按名拼接）
```
