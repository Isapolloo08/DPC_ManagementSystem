"""Compose real UI recordings and narration; requires church.mp4 for final export.
Without that asset, exports a clearly labelled REVIEW with the supplied reference.
"""
import json,subprocess,sys
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont,ImageOps
ROOT=Path(__file__).resolve().parent; REPO=ROOT.parents[3]
sys.path.insert(0,str(REPO/'build/video-runtime'))
import imageio_ffmpeg
FF=imageio_ffmpeg.get_ffmpeg_exe();BUILD=REPO/'build/dpc-narrated-video';BUILD.mkdir(parents=True,exist_ok=True)
CREAM='#FFF8EE';NAVY='#142D42';TEAL='#147C78'
def run(args):subprocess.run([FF,'-y','-hide_banner','-loglevel','error',*map(str,args)],check=True)
def font(n):
    face=ImageFont.truetype(str(ROOT.parent/'assets/fonts/body.ttf'),n)
    face.set_variation_by_axes([500]);return face
def text(draw,value,y,size=64,color=NAVY):
    lines=[];line=''
    for word in value.split():
        trial=(line+' '+word).strip()
        if draw.textlength(trial,font=font(size))>920:lines.append(line);line=word
        else:line=trial
    lines.append(line)
    for line in lines:
        draw.text((80,y),line,font=font(size),fill=color);y+=size+12
    return y
TITLES={
 'members':('Members & Families','Dashboard • Role-based navigation'),
 'attendance':('Sunday Attendance','Batch Roll Call • Save attendance'),
 'event':('Event Check-In','Confirm actual attendance'),
 'groups':('Bible Study Groups','Leaders • Disciples • Meetings'),
 'curriculum':('Curriculum','Books • Topics • Lessons'),
 'reading':('Daily Bible Reading','Scheduled Scripture readings'),
 'calendar':('Calendar','Church activities and events'),
 'invitations':('Event Invitations','Responses express intention to attend'),
 'visits':('Planned Visits','Visitor plans and follow-up'),
 'duty':('Saturday Duty','Team assignments'),
 'dishwashing':('Dishwashing Roster','Sunday fellowship assignments'),
 'announcements':('Announcements','Church and ministry updates'),
 'notifications':('Notifications','Updates and reminders'),
 'analytics':('Analytics & Trends','Attendance and ministry insights'),
 'users':('User Management','Authorized account management'),
 'backups':('Backups','Backup & Data Management')}
def background(id,title,subtitle,review=False):
    im=Image.new('RGB',(1080,1920),CREAM);d=ImageDraw.Draw(im)
    d.rounded_rectangle((70,145,370,198),radius=26,fill=TEAL);d.text((95,155),'DPC / INTRODUCTION',font=font(23),fill='white')
    y=text(d,title,260,76);text(d,subtitle,y+25,32,TEAL)
    d.rounded_rectangle((53,560,1027,1585),radius=32,fill='#D9E8E4')
    text(d,'Daet Presbyterian Church',1720,30)
    if review:text(d,'REVIEW • Church animation pending',1790,27,TEAL)
    else:text(d,'Sample data • Access varies by role',1790,25,TEAL)
    target=BUILD/(id+'-background.png');im.save(target);return target
def main():
    capture=json.loads((ROOT/'capture.json').read_text());assert not capture['errors'],capture['errors']
    church=ROOT/'assets/church.mp4';review=not church.exists(); clips=[]
    for id,duration,title,subtitle in [('intro',5,'DPC Management System','Connected in service. Growing together.'),('closing',3,'Daet Presbyterian Church','DPC Management System')]:
        bg=background(id,title,subtitle,review)
        out=BUILD/(id+'.mp4')
        if church.exists():
            source=['-stream_loop','-1','-i',church]
            visual='[1:v]scale=940:960:force_original_aspect_ratio=decrease,pad=940:960:(ow-iw)/2:(oh-ih)/2:color=0xFFF8EE[v]'
        else:
            source=['-loop','1','-i',ROOT/'assets/church-reference.png']
            visual='[1:v]scale=940:960:force_original_aspect_ratio=decrease,pad=940:960:(ow-iw)/2:(oh-ih)/2:color=0xFFF8EE,format=rgba[v]'
        run(['-loop','1','-i',bg,*source,'-filter_complex',visual+';[0:v][v]overlay=70:590,fade=t=in:d=0.2,fade=t=out:st='+str(duration-.2)+':d=0.2[out]','-map','[out]','-an','-t',duration,'-r',30,'-c:v','libx264','-preset','veryfast','-crf',20,'-pix_fmt','yuv420p',out])
    clips.append(BUILD/'intro.mp4')
    for shot in capture['shots']:
        id=shot['id'];duration=shot['duration'];title,subtitle=TITLES[id]
        bg=background(id,title,subtitle);out=BUILD/(id+'.mp4');source_duration=shot['end']-shot['start']
        # Keep real motion, with only uniform retiming to the approved scene slot.
        filters=f"[1:v]setpts=(PTS-STARTPTS)*{duration/source_duration},crop=1000:960:x='280*min(t/1.2,1)':y=40,scale=940:902,pad=940:960:0:29:color=0xffffff[v];[0:v][v]overlay=70:590,fade=t=in:d=0.15,fade=t=out:st={duration-.15}:d=0.15[out]"
        run(['-loop','1','-i',bg,'-ss',shot['start']+capture['recordingOffset'],'-t',source_duration,'-i',ROOT/'raw/ui-interactions.webm','-filter_complex',filters,'-map','[out]','-an','-t',duration,'-r',30,'-c:v','libx264','-preset','veryfast','-crf',20,'-pix_fmt','yuv420p',out]);clips.append(out)
        print('Rendered',id,flush=True)
    clips.append(BUILD/'closing.mp4')
    (BUILD/'concat.txt').write_text('\n'.join("file '"+str(p).replace('\\','/')+"'" for p in clips))
    out=ROOT/('DPC-Narrated-Introduction-REVIEW.mp4' if review else 'DPC-Narrated-Introduction.mp4')
    # Voice drives automatic music ducking; original music rises only in pauses.
    mix='[1:a]asplit=2[voice][side];[2:a]volume=0.28[music];[music][side]sidechaincompress=threshold=0.025:ratio=8:attack=20:release=350[duck];[voice][duck]amix=inputs=2:normalize=0,loudnorm=I=-16:TP=-1.5:LRA=7,afade=t=out:st=59:d=1[a]'
    run(['-f','concat','-safe',0,'-i',BUILD/'concat.txt','-i',ROOT/'assets/narration.wav','-i',ROOT.parent/'assets/original-instrumental.wav','-filter_complex',mix,'-map','0:v','-map','[a]','-c:v','copy','-c:a','aac','-b:a','192k','-ar',48000,'-ac',2,'-t',60,'-movflags','+faststart',out])
    run(['-ss',7,'-i',out,'-frames:v',1,ROOT/'poster.png'])
    print(out)
if __name__=='__main__':main()
