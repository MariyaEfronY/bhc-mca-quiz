import mongoose,{Schema,models,model} from 'mongoose';
const EventSchema=new Schema({name:{type:String,required:true},description:String,logoUrl:String,status:{type:String,enum:['DRAFT','ACTIVE','COMPLETED','ARCHIVED'],default:'DRAFT'},createdBy:{type:Schema.Types.ObjectId,ref:'Account',required:true}},{timestamps:true});
export default models.Event||model('Event',EventSchema);
