"""Generate isolated Taglish voice segments and a timed 60-second narration bed.
Requires edge-tts, numpy and FFmpeg; network receives only the public script.
"""
import asyncio, json, subprocess, sys, wave
from pathlib import Path
ROOT=Path(__file__).resolve().parent
REPO=ROOT.parents[3]
sys.path.insert(0,str(REPO/'build/video-runtime'))
import edge_tts
VOICE='fil-PH-BlessicaNeural'
SEGMENTS=[
 (0,5,'Welcome sa DPC Management System. Kasama ng ating church community.'),
 (5,13,'Mula sa dashboard, madaling makita ang impormasyon at ma-access ang members at families, ayon sa inyong role.'),
 (13,23,'I-record ang Sunday attendance gamit ang Batch Roll Call, at kumpirmahin ang actual event attendance sa check-in.'),
 (23,33,'Suportahan ang paglago sa pananampalataya sa Bible Study Groups, Curriculum, at Daily Bible Reading schedule.'),
 (33,43,'Ayusin ang church activities sa Calendar, tingnan ang invitation responses, at subaybayan ang Planned Visits.'),
 (43,51,'Makita ang Saturday Duty at Dishwashing assignments, at manatiling updated sa church announcements.'),
 (51,57,'Kasama rin ang notifications, analytics, account management, at backups para sa authorized users.'),
 (57,60,'Daet Presbyterian Church.')]
def stamp(t):
    ms=round(t*1000); return f'{ms//3600000:02}:{ms//60000%60:02}:{ms//1000%60:02},{ms%1000:03}'
async def main():
    import imageio_ffmpeg, numpy as np
    ff=imageio_ffmpeg.get_ffmpeg_exe(); bed=np.zeros(60*48000,dtype=np.float32); report=[]; subtitles=[]
    for i,(start,end,text) in enumerate(SEGMENTS):
        target=ROOT/'assets'/f'narration-{i+1:02}.mp3'
        script=target.with_suffix('.txt')
        if not target.exists() or not script.exists() or script.read_text(encoding='utf-8')!=text:
            await edge_tts.Communicate(text,VOICE,rate='+3%',pitch='+0Hz').save(str(target))
            script.write_text(text,encoding='utf-8')
        raw=subprocess.check_output([ff,'-v','error','-i',str(target),'-f','f32le','-ac','1','-ar','48000','pipe:1'])
        samples=np.frombuffer(raw,dtype=np.float32); duration=len(samples)/48000
        available=end-start-.25; tempo=max(1,duration/available)
        if tempo>1.3: raise RuntimeError(f'Segment {i+1} needs shorter wording: {duration:.2f}s')
        raw=subprocess.check_output([ff,'-v','error','-i',str(target),'-af',f'atempo={tempo},afade=t=in:d=0.025,areverse,afade=t=in:d=0.05,areverse','-f','f32le','-ac','1','-ar','48000','pipe:1'])
        samples=np.frombuffer(raw,dtype=np.float32); offset=round((start+.1)*48000);bed[offset:offset+len(samples)]=samples
        subtitles.append(f'{i+1}\n{stamp(start+.1)} --> {stamp(start+.1+len(samples)/48000)}\n{text}\n')
        report.append(dict(start=start,end=end,text=text,voice=VOICE,original_duration=duration,tempo=tempo))
    with wave.open(str(ROOT/'assets/narration.wav'),'wb') as wav:
        wav.setparams((1,2,48000,0,'NONE','not compressed'));wav.writeframes((np.clip(bed,-1,1)*32767).astype('<i2').tobytes())
    (ROOT/'narration.srt').write_text('\n'.join(subtitles),encoding='utf-8')
    (ROOT/'narration.json').write_text(json.dumps(report,indent=2,ensure_ascii=False),encoding='utf-8')
    print(json.dumps(report,indent=2))
if __name__=='__main__': asyncio.run(main())
