let context, timer, note=0, music, effects;
const melody=[62,69,72,76,74,69,67,65,62,67,70,74,72,67,65,60];
function tone(hz,when,length,gain,type='sine',bus=music){
 if(!context||!bus)return;
 const voice=context.createOscillator(), envelope=context.createGain();
 voice.type=type;voice.frequency.value=hz;envelope.gain.setValueAtTime(.0001,when);
 envelope.gain.exponentialRampToValueAtTime(gain,when+.035);envelope.gain.exponentialRampToValueAtTime(.0001,when+length);
 voice.connect(envelope);envelope.connect(bus);voice.start(when);voice.stop(when+length+.02);
}
export function audioSettings(settings){
 if(!context)return;music.gain.value=(settings.music??24)/100;effects.gain.value=(settings.effects??45)/100;
}
export function awaken(settings){
 if(!context){const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)return;context=new Audio();music=context.createGain();effects=context.createGain();music.connect(context.destination);effects.connect(context.destination);}
 audioSettings(settings);if(context.state==='suspended')context.resume().catch(()=>{});
 if(!timer)timer=setInterval(()=>{if(document.hidden||!music.gain.value)return;const t=context.currentTime,m=melody[note++%melody.length];tone(440*Math.pow(2,(m-69)/12),t,1.7,.1,'triangle');if(note%4===1)tone(146.83,t,2.1,.12);if(note%8===0){tone(1568,t+.25,.13,.025);tone(1760,t+.45,.15,.018)}},750);
}
export function chime(){if(context){tone(659.25,context.currentTime,.25,.12,'sine',effects);tone(987.77,context.currentTime+.09,.38,.085,'sine',effects)}}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&context){clearInterval(timer);timer=null;context.suspend().catch(()=>{})}});

