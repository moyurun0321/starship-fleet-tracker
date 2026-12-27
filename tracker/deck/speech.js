// The dedicated worker downloads weights only on explicit opt-in. No audio
// is supplied during setup. Inference receives an in-memory PCM window.
let recognize;
self.onmessage=async({data})=>{
 try{
  if(data.init){
   const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js');
   env.allowLocalModels=false;
   env.backends.onnx.wasm.numThreads=1;
   env.backends.onnx.wasm.proxy=false;
   recognize=await pipeline('automatic-speech-recognition','Xenova/whisper-tiny.en',{device:'wasm',dtype:'q8'});
   self.postMessage({ready:true});
  }else if(recognize&&data.pcm instanceof Float32Array){
   const result=await recognize(data.pcm,{max_new_tokens:56,do_sample:false});
   self.postMessage({text:result.text,epoch:data.epoch,met:data.met,flight:data.flight});
  }
 }catch{self.postMessage({error:true})}
};
