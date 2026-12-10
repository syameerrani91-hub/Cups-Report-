"""Prototype reader for ISONIC .fmp files (header 'CKW:9').
Structure found by reverse-engineering 3 sample files (L2950, 24-May-2022):
  - header floats (meaning of most fields NOT yet confirmed against ISONIC software)
  - date string, operator name
  - ~420 uint16 curve (likely DAC/TCG)
  - 'ASCANS' + raw-deflate block -> 400 A-scans x 400 samples, uint16 amplitude
Usage: python3 fmp_reader.py file1.fmp [file2.fmp ...]  -> writes <file>.png next to output dir
"""
import struct, sys, zlib, re, os
import numpy as np

def read_fmp(path):
    d = open(path, 'rb').read()
    if d[4:9] != b'CKW:9':
        raise ValueError('Not an ISONIC CKW:9 .fmp file')
    f = lambda o: struct.unpack('<f', d[o:o+4])[0]
    date = re.search(rb'\d{2}-[A-Za-z]{3}-\d{4}', d[:0x200]).group().decode()
    n = d[0x10a]; operator = d[0x10c:0x10c+n-1].decode(errors='replace')
    a = d.find(b'ASCANS') + 6
    raw = zlib.decompressobj(-15).decompress(d[a:])
    ascans = np.frombuffer(raw, dtype='<u2').reshape(400, -1)
    name = os.path.basename(path)
    m = re.search(r'(L\d+)\.(ps\d+)\.(upstream|downstream)', name, re.I)
    return dict(file=name, date=date, operator=operator,
                line=m.group(1) if m else None, support=m.group(2).upper() if m else None,
                direction=m.group(3).lower() if m else None,
                # tentative meanings - to be confirmed:
                gain_dB=f(0x0f), velocity=f(0x1b), range_end=f(0xf8),
                ascans=ascans)

if __name__ == '__main__':
    import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
    files = sys.argv[1:]
    fig, ax = plt.subplots(2, len(files), figsize=(5.5*len(files), 8), squeeze=False)
    for i, p in enumerate(files):
        r = read_fmp(p); m = r['ascans']
        t = f"{r['line']} {r['support']} {r['direction']}\n{r['date']} / {r['operator']}"
        ax[0, i].imshow(m.T, aspect='auto', cmap='jet'); ax[0, i].set_title(t)
        ax[0, i].set_xlabel('A-scan no.'); ax[0, i].set_ylabel('sample (time/distance)')
        ax[1, i].plot(m.max(axis=0), label='peak envelope (all A-scans)')
        ax[1, i].set_xlabel('sample'); ax[1, i].set_ylabel('amplitude'); ax[1, i].legend()
        print({k: v for k, v in r.items() if k != 'ascans'}, 'peak', m.max(), 'at sample', np.unravel_index(m.argmax(), m.shape))
    plt.tight_layout(); plt.savefig(sys.argv[0].replace('fmp_reader.py', 'L2950_preview.png'), dpi=90)
