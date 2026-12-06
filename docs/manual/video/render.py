"""Editable local video compositor: Pillow frames, original music, FFmpeg H.264/AAC."""
from pathlib import Path
from functools import lru_cache
import argparse, json, math, os, shutil, subprocess, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageOps
sys.dont_write_bytecode=True
from music import compose

ROOT=Path(__file__).resolve().parent
REPO=ROOT.parents[2]
BUILD=REPO/'build'/'dpc-intro-video'
CONFIG=json.loads((ROOT/'timeline.json').read_text(encoding='utf-8'))
ASSETS=ROOT/'assets'
W,H=1080,1920
NAVY=CONFIG['palette']['navy'];TEAL=CONFIG['palette']['teal'];CREAM=CONFIG['palette']['cream']
SCENES=CONFIG['scenes']
BUILD.mkdir(parents=True,exist_ok=True)

@lru_cache(maxsize=32)
def font(size,heading=False):
    face=ImageFont.truetype(str(ASSETS/'fonts'/('title.ttf' if heading else 'body.ttf')),size)
    if not heading:face.set_variation_by_axes([500])
    return face

def ease(p):return 1-(1-max(0,min(1,p)))**3

def write(layer,txt,x,y,size,color,heading=False,line_gap=0):
    draw=ImageDraw.Draw(layer);face=font(size,heading)
    for row in txt.split('\n'):
        width=draw.textlength(row,font=face)
        if x+width>W-65:raise ValueError(f'Text overflows safe margin: {row} ({width})')
        draw.text((x,y),row,font=face,fill=color,anchor='lt')
        y+=size+line_gap

def multiline_fit(txt,size,max_width=890):
    words=txt.split();lines=[];line=''
    for word in words:
        trial=(line+' '+word).strip()
        if font(size).getlength(trial)>max_width and line:lines.append(line);line=word
        else:line=trial
    if line:lines.append(line)
    return '\n'.join(lines)

def find_ffmpeg(explicit):
    if explicit:return str(Path(explicit).resolve())
    if os.environ.get('FFMPEG_EXE'):return os.environ['FFMPEG_EXE']
    located=shutil.which('ffmpeg')
    if located:return located
    sys.path.insert(0,str(REPO/'build'/'video-runtime'))
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except ImportError as error:
        raise RuntimeError('Provide --ffmpeg or install imageio-ffmpeg in the chosen Python environment.') from error

def check_timeline():
    cursor=0
    for scene in SCENES:
        assert scene['start']==cursor and scene['end']>cursor,scene
        cursor=scene['end']
        if 'asset' in scene:
            assert (ASSETS/scene['asset']).exists(),scene['asset']
            im=Image.open(ASSETS/scene['asset']);x,y,w,h=scene['crop']
            assert x>=0 and y>=0 and x+w<=im.width and y+h<=im.height,(scene['asset'],scene['crop'],im.size)
    assert cursor==CONFIG['duration']==60

ART=Image.open(ASSETS/'cartoon.png').convert('RGB')
HERO=ART.crop((int(ART.width*.48),0,ART.width,ART.height))

class Scene:
    def __init__(self,index,data):
        self.index=index;self.data=data;self.length=data['end']-data['start']
        self.base=Image.new('RGBA',(W,H),CREAM)
        self.text=Image.new('RGBA',(W,H))
        self.image=None;self.mask=None;self.shadow=None;self.small_hero=None
        if data['mode'] in ('intro','closing'):
            write(self.text,data['category'],88,182,28,TEAL)
            size=140 if data['mode']=='intro' else 129
            write(self.text,data['title'],88,285,size,NAVY,True,0)
            write(self.text,data['subtitle'],88,748,38,TEAL)
            self.image=ImageOps.fit(HERO,(936,940),method=Image.Resampling.LANCZOS)
            self.image_pos=(72,870)
            self.image_size=(936,940)
        else:
            write(self.text,'DPC / '+data['category'],88,185,28,TEAL)
            write(self.text,data['title'],88,282,112,NAVY,True,3)
            subtitle=multiline_fit(data['subtitle'],38)
            write(self.text,subtitle,88,550,38,NAVY,False,12)
            im=Image.open(ASSETS/data['asset']).convert('RGB')
            x,y,w,h=data['crop'];im=im.crop((x,y,x+w,y+h))
            # Preserve the chosen excerpt and protect its labels with inner paper margins.
            ph=max(380,min(900,round(888*im.height/im.width)+48))
            self.image=Image.new('RGB',(936,ph),'white')
            contained=ImageOps.contain(im,(888,ph-48),method=Image.Resampling.LANCZOS)
            self.image.paste(contained,((936-contained.width)//2,(ph-contained.height)//2))
            self.image_pos=(72,690+(900-ph)//2);self.image_size=(936,ph)
            if ph<510:
                self.image_pos=(72,735)
                self.small_hero=ImageOps.fit(HERO,(640,430),method=Image.Resampling.LANCZOS)
            self.mask=Image.new('L',self.image_size)
            ImageDraw.Draw(self.mask).rounded_rectangle((0,0,935,ph-1),radius=44,fill=255)
            self.shadow=Image.new('RGBA',(1020,ph+92))
            ImageDraw.Draw(self.shadow).rounded_rectangle((40,38,979,ph+39),radius=48,fill=(20,45,66,37))
            self.shadow=self.shadow.filter(ImageFilter.GaussianBlur(21))
            detail=multiline_fit(data['detail'],34,max_width=890)
            write(self.base,detail,88,1645,34,TEAL,False,10)
            write(self.base,'Sample screen preview',88,1785,25,'#687B84')
            # Native chapter counter; no tutorial or step instructions are shown.
            write(self.base,f'{index:02d} / 17',880,1785,25,'#687B84')
    def frame(self,time):
        local=max(0,min(self.length,time-self.data['start']))
        progress=local/self.length
        enter=ease(local/.65)
        canvas=self.base.copy()
        scale=1.006+.028*ease(progress)
        iw,ih=self.image_size
        picture=self.image.resize((round(iw*scale),round(ih*scale)),Image.Resampling.BICUBIC)
        left=(picture.width-iw)//2;top=(picture.height-ih)//2
        picture=picture.crop((left,top,left+iw,top+ih)).convert('RGBA')
        x,y=self.image_pos
        y+=round((1-enter)*40+math.sin(local*1.1)*5)
        if self.shadow is not None:canvas.alpha_composite(self.shadow,(x-42,y-35))
        if self.mask is not None:picture.putalpha(self.mask)
        canvas.alpha_composite(picture,(x,y))
        if self.small_hero is not None:
            # Reused manual artwork supports wide screen excerpts as a background illustration.
            canvas.alpha_composite(self.small_hero.convert('RGBA'),(220,1180+round(math.sin(local)*4)))
        text=self.text.copy()
        if enter<1:text.putalpha(text.getchannel('A').point(lambda v:round(v*enter)))
        canvas.alpha_composite(text,(0,round((1-enter)*22)))
        return canvas.convert('RGB')

check_timeline()
LAYERS=[Scene(i,d) for i,d in enumerate(SCENES)]

def frame(t):
    index=max(i for i,d in enumerate(SCENES) if d['start']<=t)
    current=LAYERS[index].frame(t)
    elapsed=t-SCENES[index]['start'];transition=CONFIG['transition_seconds']
    if index and elapsed<transition:
        previous=LAYERS[index-1].frame(SCENES[index]['start']-.001)
        current=Image.blend(previous,current,ease(elapsed/transition))
    return current

def make_stills():
    out=BUILD/'stills';out.mkdir(exist_ok=True)
    for i,scene in enumerate(SCENES):
        t=(scene['start']+scene['end'])/2
        frame(t).save(out/f'scene-{i+1:02d}.png')
    # Poster has complete title visibility, unlike the first animation frame.
    frame(2.5).save(ROOT/'poster.png')
    return out

def render(output,width,fps,ffmpeg):
    audio=ASSETS/'original-instrumental.wav'
    audio_info=compose(audio) if not audio.exists() else {'duration':60,'sample_rate':48000,'original':True}
    height=round(width*16/9)
    count=round(CONFIG['duration']*fps)
    args=[ffmpeg,'-hide_banner','-loglevel','warning','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{width}x{height}','-r',str(fps),'-i','pipe:0','-i',str(audio),'-map','0:v:0','-map','1:a:0','-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-af','loudnorm=I=-18:TP=-1.5:LRA=7','-ar','48000','-t','60','-movflags','+faststart',str(output)]
    with open(BUILD/'encode.log','w',encoding='utf-8') as log:
        process=subprocess.Popen(args,stdin=subprocess.PIPE,stderr=log)
        try:
            for number in range(count):
                picture=frame(number/fps)
                if width!=W:picture=picture.resize((width,height),Image.Resampling.LANCZOS)
                process.stdin.write(picture.tobytes())
                if number%(fps*5)==0:print(f'Rendered {number/fps:.0f}s / 60s',flush=True)
            process.stdin.close()
            code=process.wait()
            if code:raise RuntimeError(f'FFmpeg failed ({code}); inspect {BUILD / "encode.log"}')
        except BaseException:
            process.kill();raise
    info={'title':CONFIG['title'],'output':str(output),'duration_seconds':60,'width':width,'height':height,'fps':fps,'frames':count,'scenes':len(SCENES),'video_codec':'H.264','audio_codec':'AAC','audio':audio_info,'source':'timeline.json / render.py / music.py','no_live_data':True}
    (BUILD/'render-report.json').write_text(json.dumps(info,indent=2),encoding='utf-8')
    print(f'Finished {output} ({output.stat().st_size/1048576:.1f} MiB)',flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--stills-only',action='store_true')
    parser.add_argument('--preview',action='store_true')
    parser.add_argument('--ffmpeg')
    options=parser.parse_args()
    print('Scene timing, crops and text safe margins verified.',flush=True)
    make_stills()
    if not options.stills_only:
        render(BUILD/'preview.mp4' if options.preview else ROOT/'DPC-System-Introduction.mp4',540 if options.preview else 1080,15 if options.preview else 30,find_ffmpeg(options.ffmpeg))
