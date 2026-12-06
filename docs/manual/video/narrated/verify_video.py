"""Read-only media checks for final duration, decode, frames, audio and fast-start."""
from pathlib import Path
import hashlib,json,subprocess,sys
import numpy as np

ROOT=Path(__file__).resolve().parent
REPO=ROOT.parents[3]
sys.path.insert(0,str(REPO/'build'/'video-runtime'))
import imageio_ffmpeg
movie=ROOT/'DPC-Narrated-Introduction-REVIEW.mp4'
ffmpeg=imageio_ffmpeg.get_ffmpeg_exe()
reader=imageio_ffmpeg.read_frames(str(movie),pix_fmt='rgb24')
metadata=next(reader);reader.close()
assert tuple(metadata['size'])==(1080,1920),metadata
assert metadata['fps']==30,metadata
assert abs(metadata['duration']-60)<.04,metadata
decode=subprocess.run([ffmpeg,'-hide_banner','-v','error','-i',str(movie),'-map','0:v:0','-map','0:a:0','-progress','pipe:1','-f','null','-'],capture_output=True,text=True)
assert decode.returncode==0 and not decode.stderr.strip(),decode.stderr
frame_counts=[int(line.split('=')[1]) for line in decode.stdout.splitlines() if line.startswith('frame=')]
assert frame_counts[-1]==1800,frame_counts[-1]
audio=subprocess.run([ffmpeg,'-v','error','-i',str(movie),'-vn','-c:a','pcm_f32le','-ar','48000','-f','f32le','pipe:1'],capture_output=True,check=True)
samples=np.frombuffer(audio.stdout,dtype='<f4').reshape(-1,2)
peak=float(np.max(np.abs(samples)));rms=float(np.sqrt(np.mean(samples**2)))
assert 0.02<rms<0.3 and peak<1.0,(rms,peak)
assert abs(len(samples)/48000-60)<.05,len(samples)/48000
boxes=[]
with movie.open('rb') as media:
    position=0
    while position<movie.stat().st_size:
        media.seek(position);header=media.read(8)
        length=int.from_bytes(header[:4],'big');name=header[4:8].decode('ascii')
        if length==1:length=int.from_bytes(media.read(8),'big')
        elif length==0:length=movie.stat().st_size-position
        boxes.append(name);position+=length
assert boxes.index('moov')<boxes.index('mdat'),boxes
result={'duration_seconds':metadata['duration'],'width':1080,'height':1920,'fps':30,'decoded_frames':frame_counts[-1],'codec':metadata['codec'],'full_decode_passed':True,'audio_peak':peak,'audio_rms':rms,'audio_sample_rate':48000,'audio_channels':2,'audio_duration_seconds':len(samples)/48000,'audio_clipping':False,'fast_start':True,'sha256':hashlib.sha256(movie.read_bytes()).hexdigest()}
(ROOT/'verification.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
print(json.dumps(result,indent=2))

