// Node 没有内置 tar 读写器。复用 verify 检查的 python3 标准库，
// -I 隔离工作目录和环境；参数走 argv，归档内的名字只当数据。
// 不用 extractall：手动写普通文件，在临时目录核对整个包后才碰目标。
export const archiveProgram = String.raw`
import gzip, hashlib, json, os, shutil, subprocess, sys, tarfile, tempfile
from pathlib import Path, PureWindowsPath

os.umask(0o077)
action, root, path, *trees = sys.argv[1:]
private = Path(root) / 'private'
manifest = 'SHA256SUMS.json'

def fail(message, code=4):
    print(message)
    sys.exit(code)

def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(65536), b''):
            h.update(chunk)
    return h.hexdigest()

# 比的是不是同一个目录，不比拼写：Mac 上 Private 和 private 是同一个。
def within(folder, outer):
    folder = folder.resolve()
    return outer.exists() and any(p.exists() and p.samefile(outer) for p in [folder, *folder.parents])

def inside(folder):
    return any(within(folder, Path(tree)) for tree in trees)

def ignored():
    # 要整个目录被忽略。只写 private/* 的话，里面自带的 .gitignore 能把文件重新放出来。
    # git 只有看到目录真的在，才认 private/ 这条规则。
    fresh = not private.exists()
    private.mkdir(exist_ok=True)
    asked = subprocess.run(['git', '-C', root, 'check-ignore', '-q', 'private'], capture_output=True)
    if asked.returncode != 0:
        if fresh:
            private.rmdir()
        fail('BizLode 的 .gitignore 没有挡住整个 private/，先补上一行 private/ 再搬', 1)

def stop(error):
    raise error

def listing():
    # os.walk 默认跳过读不了的目录，rglob 也是；漏了文件还报成功，换完电脑才会发现。
    found = []
    for folder, dirs, names in os.walk(private, onerror=stop):
        for name in dirs + names:
            file = Path(folder) / name
            if file.is_symlink() or not (file.is_dir() or file.is_file()):
                fail('private/ 中有软链或特殊文件，无法打包')
            if file.is_file():
                found.append(file)
    return sorted(found)

def pack(target):
    directory = target.parent.resolve()
    if inside(directory):
        fail('打包目录必须在两个仓库的所有工作区之外', 2)
    if not private.is_dir():
        fail('缺少 private/，无法打包', 1)
    ignored()
    directory.mkdir(parents=True, exist_ok=True)
    hashes = {}
    with tempfile.TemporaryDirectory(dir=directory) as tmp:
        package = Path(tmp) / 'data.tar.gz'
        with tarfile.open(package, 'w:gz', dereference=True) as tar:
            for file in listing():
                name = file.relative_to(private.parent).as_posix()
                if '\\' in name:
                    fail('文件名中不能有反斜杠')
                hashes[name] = digest(file)
                tar.add(file, arcname=name, recursive=False)
            if not hashes:
                fail('private/ 里没有可打包的文件', 1)
            index = Path(tmp) / manifest
            index.write_text(json.dumps(hashes), encoding='utf-8')
            tar.add(index, arcname=manifest)
        # 重新打开包，逐个和现在的 private/ 对一遍。
        with tarfile.open(package, 'r:gz') as tar:
            packed = {m.name: hashlib.sha256(tar.extractfile(m).read()).hexdigest() for m in tar if m.name != manifest}
        if packed != {f.relative_to(private.parent).as_posix(): digest(f) for f in listing()}:
            fail('包里的内容和 private/ 对不上，没有生成')
        package.chmod(0o600)
        # 排他创建，已有同名文件（包括软链）也绝不覆盖。
        try:
            with target.open('xb') as output, package.open('rb') as source:
                shutil.copyfileobj(source, output)
        except FileExistsError:
            fail('已有同名压缩包，请换一个目录')
    print(target)
    print('装了', len(hashes), '个文件，已逐个核对')
    print('里面有真名。只用隔空投送或 U 盘，不发网盘和聊天软件，传完删掉。')

def unpack(package, tmp):
    if inside(private) or any(within(Path(tree), private) for tree in trees):
        fail('BizLode 和公开仓库的目录套在一起，不能往里放真名。先把它们分开', 2)
    if not package.is_file():
        fail('找不到压缩包', 1)
    ignored()
    # 读至 gzip 末尾，连同 CRC 一起核对。
    raw = tmp / 'archive.tar'
    with gzip.open(package, 'rb') as source, raw.open('xb') as output:
        shutil.copyfileobj(source, output)
    hashes = {}
    with tarfile.open(raw, 'r:') as tar:
        for member in tar:
            name = member.name
            parts = name.split('/')
            if (not member.isfile() or any(p in ('', '.', '..') for p in parts)
                or '\\' in name or PureWindowsPath(name).drive
                or (name != manifest and (parts[0] != 'private' or len(parts) < 2))):
                fail('压缩包含不安全路径、链接或特殊文件')
            file = tmp / name
            file.parent.mkdir(parents=True, exist_ok=True)
            with tar.extractfile(member) as source, file.open('xb') as output:
                shutil.copyfileobj(source, output)
            if name != manifest:
                hashes[name] = digest(file)
    if not hashes or json.loads((tmp / manifest).read_text(encoding='utf-8')) != hashes:
        fail('SHA-256 清单与文件不符')
    new, conflicts = [], []
    for name, sha in hashes.items():
        file = private.parent / name
        parents = file.relative_to(private).parts[:-1]
        folder = private
        for part in parents:
            folder = folder / part
            if folder.is_symlink() or (folder.exists() and not folder.is_dir()):
                conflicts.append(name)
                break
        else:
            if file.is_symlink() or (file.exists() and (not file.is_file() or digest(file) != sha)):
                conflicts.append(name)
            elif not file.exists():
                new.append(name)
    if conflicts:
        for name in conflicts:
            print('冲突', json.dumps(name, ensure_ascii=False))
        fail('目标有不同内容，一个文件也没写')
    for name in new:
        target = private.parent / name
        target.parent.mkdir(parents=True, exist_ok=True)
        with target.open('xb') as output, (tmp / name).open('rb') as source:
            shutil.copyfileobj(source, output)
    print('SHA-256 全部通过，恢复', len(new), '个，跳过相同文件', len(hashes) - len(new), '个')

try:
    if private.is_symlink():
        fail('private/ 不能是软链')
    if action == 'pack':
        pack(Path(path))
    else:
        if inside(Path(tempfile.gettempdir())):
            fail('临时目录在公开仓库里，换一个 TMPDIR 再试', 2)
        with tempfile.TemporaryDirectory() as tmp:
            unpack(Path(path), Path(tmp))
except Exception:
    fail('读写失败，请检查压缩包、SHA-256 清单、文件权限和路径')
`
