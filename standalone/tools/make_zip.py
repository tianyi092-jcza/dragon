"""把暂存目录打成 zip（发布用）。

Windows 的 `tar.exe -a` 会用 ANSI 代码页写非 ASCII 文件名，却仍置 UTF-8 标志位，
解压到别的机器就是乱码；这里用 zipfile 写真正 UTF-8 的名字。

用法：python make_zip.py <stageDir> <zipPath>
"""
import os
import sys
import zipfile


def main() -> int:
    if len(sys.argv) != 3:
        sys.stderr.write('usage: make_zip.py <stageDir> <zipPath>\n')
        return 2
    stage, target = (os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2]))
    if not os.path.isdir(stage):
        sys.stderr.write(f'stage directory missing: {stage}\n')
        return 1
    root = os.path.dirname(stage)
    base = os.path.basename(stage)
    entries = []
    for directory, dirnames, filenames in os.walk(stage):
        dirnames.sort()
        for name in sorted(filenames):
            full = os.path.join(directory, name)
            entries.append((os.path.relpath(full, root).replace(os.sep, '/'), full))
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with zipfile.ZipFile(target, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for arcname, full in entries:
            archive.write(full, arcname)
    sys.stdout.write(f'{target} files={len(entries)} bytes={os.path.getsize(target)}\n')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
