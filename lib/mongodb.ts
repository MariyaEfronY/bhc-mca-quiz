import mongoose from 'mongoose';
const uri=process.env.MONGODB_URI;
if(!uri) console.warn('MONGODB_URI is not configured');
let cached=(global as typeof globalThis & {_mongoose?:{conn:typeof mongoose|null;promise:Promise<typeof mongoose>|null}})._mongoose;
if(!cached)cached=(global as typeof globalThis & {_mongoose?:{conn:typeof mongoose|null;promise:Promise<typeof mongoose>|null}})._mongoose={conn:null,promise:null};
export default async function connectDB(){if(!uri)throw new Error('MONGODB_URI is not configured');if(cached!.conn)return cached!.conn;if(!cached!.promise)cached!.promise=mongoose.connect(uri,{bufferCommands:false});cached!.conn=await cached!.promise;return cached!.conn;}
