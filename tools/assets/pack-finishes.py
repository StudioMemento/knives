"""Rebuild the two runtime KTX2 catalogues from the Painter WebP masters."""
import argparse
import concurrent.futures
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import tempfile

from PIL import Image

PUBLIC = Path(__file__).resolve().parents[2] / 'tools/source'
TARGET = Path(__file__).resolve().parents[2] / 'public/finishes/v78'


def compact_mips(data, max_size):
    fields = list(struct.unpack_from('<9I', data, 12))
    width, height = fields[2:4]
    skip = 0
    while max(width, height) > max_size:
        width, height = max(1, width // 2), max(1, height // 2)
        skip += 1
    if not skip:
        return data
    dfd, dfd_size, keys, keys_size, _, global_size = struct.unpack_from('<4I2Q', data, 48)
    if fields[8] != 2 or global_size:
        raise ValueError('Expected independent UASTC/Zstandard mip levels')
    levels = [struct.unpack_from('<3Q', data, 80 + 24*i) for i in range(skip, fields[7])]
    fields[2], fields[3], fields[7] = width, height, len(levels)
    result = bytearray(data[:12] + struct.pack('<9I', *fields) + bytes(32 + len(levels)*24))
    dfd_offset = len(result)
    result.extend(data[dfd:dfd+dfd_size]); result.extend(bytes(-len(result) % 4))
    keys_offset = len(result)
    result.extend(data[keys:keys+keys_size])
    struct.pack_into('<4I2Q', result, 48, dfd_offset, dfd_size, keys_offset, keys_size, 0, 0)
    for i in reversed(range(len(levels))):
        start, size, raw = levels[i]
        result.extend(bytes(-len(result) % 8))
        struct.pack_into('<3Q', result, 80 + 24*i, len(result), size, raw)
        result.extend(data[start:start+size])
    return result


def encode(source, folder, encoder):
    material, part = source.relative_to(PUBLIC / 'pbr').parts[:2]
    color = source.stem.endswith('BaseColor')
    wood = material in ('tris', 'quad') and part == 'handle'
    detail = part == 'blade' or 'GrainNormal' in source.name or 'Curvature' in source.name or (
        part == 'handle' and ('Normal' in source.name or 'ORM' in source.name or wood and color))
    size = 1024 if detail else 512
    if source.stem.startswith('S06_') and material == 'hyper' and part == 'blade':
        size = 2048
    key = hashlib.sha256(str(source.relative_to(PUBLIC)).encode()).hexdigest()
    png, ktx = folder / (key + '.png'), folder / (key + '.ktx2')
    with Image.open(source) as image:
        image = image.convert('RGBA' if 'A' in image.getbands() else 'RGB')
        image.thumbnail((size, size), Image.Resampling.LANCZOS)
        image.save(png, compress_level=1)
    args = [encoder, '-ktx2', '-uastc', '-uastc_level', '1', '-uastc_rdo_l', '1.25',
            '-uastc_rdo_d', '4096', '-ktx2_zstandard_level', '7', '-mipmap', '-mip_filter',
            'box', '-no_multithreading', '-file', str(png), '-output_file', str(ktx)]
    if not color:
        args.append('-linear')
    if 'Normal' in source.name:
        args.append('-mip_renorm')
    subprocess.run(args, check=True, stdout=subprocess.DEVNULL)
    png.unlink()
    compact = 512 if part == 'blade' or part == 'handle' and (wood or 'Normal' in source.name or 'ORM' in source.name) else 256
    return source, ktx, compact


def bundle(images, tier):
    directory = TARGET / tier
    directory.mkdir(parents=True, exist_ok=True)
    manifest = []
    for group in sorted({source.parent for source, _, _ in images}):
        content, entries = bytearray(), []
        for source, ktx, limit in images:
            if source.parent != group:
                continue
            data = ktx.read_bytes()
            if tier == 'compact':
                data = compact_mips(data, limit)
            entries.append([source.name, len(content), len(data)])
            content.extend(data)
        slug = '-'.join(group.relative_to(PUBLIC / 'pbr').parts[:-1])
        name = f'{slug}.{hashlib.sha256(content).hexdigest()[:10]}.bin'
        (directory / name).write_bytes(content)
        manifest.append(dict(file=name, prefix='/' + group.relative_to(PUBLIC).as_posix() + '/', entries=entries))
    index = directory / 'index.json'
    temp = index.with_suffix('.tmp')
    temp.write_text(json.dumps(manifest, separators=(',', ':')))
    temp.replace(index)
    keep = {pack['file'] for pack in manifest}
    for stale in directory.glob('*.bin'):
        if stale.name not in keep:
            stale.unlink()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--encoder', default='basisu', help='Basis Universal CLI 1.16 or compatible')
    parser.add_argument('--jobs', type=int, default=4)
    args = parser.parse_args()
    sources = sorted((PUBLIC / 'pbr').glob('**/web/*.webp'))
    if not sources:
        parser.error('No WebP masters found under tools/source/pbr')
    with tempfile.TemporaryDirectory() as temp_dir, concurrent.futures.ThreadPoolExecutor(max(1, args.jobs)) as pool:
        images = list(pool.map(lambda p: encode(p, Path(temp_dir), args.encoder), sources))
        for tier in ('full', 'compact'):
            bundle(images, tier)
