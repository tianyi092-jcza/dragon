<script setup>
import { reactive, onMounted, onBeforeUnmount } from 'vue';
import BaseMapPanel from './BaseMapPanel.vue';
const props=defineProps({gameId:String,chapterId:String,actions:Object,busy:Boolean});
const emit=defineEmits(['dirty']);
const model=reactive({gameScoped:true,chapterId:props.chapterId,gameId:props.gameId,layers:[],materials:[],waters:[],loaded:false,exists:false,locked:true});
const session=props.actions.openChapterMap(props.gameId,props.chapterId,part=>{
  Object.assign(model,part);
  if('dirty' in part || 'pendingForm' in part)emit('dirty',Boolean(model.dirty || model.pendingForm));
});
const actions={...session.actions,async save(){const previous=model.version;await session.actions.save();if(model.version!==previous)await props.actions.loadCopy();}};
onMounted(()=>actions.enter());
onBeforeUnmount(()=>{session.dispose();emit('dirty',false);});
</script>
<template><BaseMapPanel :model="model" :actions="actions" :busy="busy" /></template>
