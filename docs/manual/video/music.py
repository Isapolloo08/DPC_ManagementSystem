"""Original 60-second instrumental. No recordings, loops or third-party melody."""
from pathlib import Path
import wave
import numpy as np

SR=48000
DURATION=60

def compose(target: Path):
    rng=np.random.default_rng(20261014)
    mix=np.zeros((SR*DURATION,2),dtype=np.float64)
    def add(start,note,duration,volume,pan=0,kind='keys'):
        offset=int(start*SR); count=min(int(duration*SR),len(mix)-offset)
        if count<=0:return
        t=np.arange(count)/SR
        frequency=440*2**((note-69)/12)
        if kind=='bass':
            sound=np.sin(2*np.pi*frequency*t)+0.16*np.sin(4*np.pi*frequency*t)
            env=(1-np.exp(-t*65))*np.exp(-t*3.2)
        else:
            sound=np.sin(2*np.pi*frequency*t)+0.22*np.sin(4*np.pi*frequency*t)*np.exp(-t*5)+0.08*np.sin(6*np.pi*frequency*t)*np.exp(-t*8)
            env=(1-np.exp(-t*180))*np.exp(-t*4.8)
        sound*=env*volume
        angle=(pan+1)*np.pi/4
        mix[offset:offset+count,0]+=sound*np.cos(angle)
        mix[offset:offset+count,1]+=sound*np.sin(angle)
    # D major / B minor / G major / A major, with an original diatonic motif.
    chords=[(50,62,66,69),(47,62,66,71),(43,62,67,71),(45,61,64,69)]
    motifs=[[74,78,81,78,76,74,73,69],[74,78,83,81,78,76,74,71],[74,79,83,81,79,78,76,74],[73,76,81,78,76,73,71,69]]
    beat=0.625
    for bar in range(24):
        at=bar*2.5; chord=chords[bar%4]
        for b in (0,2):add(at+b*beat,chord[0],1.25,0.11,kind='bass')
        for eighth in range(8):
            pos=at+eighth*beat/2
            add(pos,chord[1+eighth%3],0.9,0.043,-0.3 if eighth%2 else 0.3)
            # Melody rests create breathing room for the feature cards.
            if eighth in (0,1,3,4,6):
                note=motifs[bar%4][eighth]+(12 if bar in (8,9,16,17) else 0)
                add(pos,note,0.95,0.057,0.12)
        for b in range(4):
            start=int((at+b*beat)*SR);n=int(0.16*SR);t=np.arange(n)/SR
            kick=np.sin(2*np.pi*(48*t+50*0.022*(1-np.exp(-t/0.022))))*np.exp(-t*34)*0.045
            mix[start:start+n]+=kick[:,None]
            off=int((at+(b+0.5)*beat)*SR);n=int(0.085*SR);t=np.arange(n)/SR
            noise=rng.standard_normal(n);noise=np.diff(noise,prepend=noise[0])
            shaker=noise*np.exp(-t*70)*0.009
            mix[off:off+n]+=shaker[:,None]
    # A short final D chord resolves the composition before the closing fade.
    for note in (50,62,66,69,74):add(57.5,note,2.4,0.05)
    fade=np.ones(len(mix));fade[:int(SR*0.8)]=np.linspace(0,1,int(SR*0.8))
    fade[-int(SR*2.2):]=np.linspace(1,0,int(SR*2.2))
    mix*=fade[:,None]
    peak=np.max(np.abs(mix));mix*=0.65/max(peak,1e-9)
    # Quiet instrumental bed; gentle headroom is retained for social playback.
    mix*=0.8
    pcm=(np.clip(mix,-1,1)*32767).astype('<i2')
    with wave.open(str(target),'wb') as out:
        out.setnchannels(2);out.setsampwidth(2);out.setframerate(SR);out.writeframes(pcm.tobytes())
    return {'duration':DURATION,'sample_rate':SR,'peak':float(np.max(np.abs(mix))),'rms':float(np.sqrt(np.mean(mix**2))),'original':True}

if __name__=='__main__':
    destination=Path(__file__).resolve().parent/'assets'/'original-instrumental.wav'
    print(compose(destination))
