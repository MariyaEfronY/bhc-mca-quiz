import { cookies } from 'next/headers';
import { SignJWT, jwtVerify } from 'jose';
import { NextRequest, NextResponse } from 'next/server';
const secret=()=>new TextEncoder().encode(process.env.AUTH_SECRET||'development-only-change-this-secret-32');
export type Session={sub:string;role:'SUPER_ADMIN'|'ORGANIZER'|'PROJECTOR';eventId?:string;name?:string};
export async function signSession(data:Session){return new SignJWT(data).setProtectedHeader({alg:'HS256'}).setIssuedAt().setExpirationTime('12h').sign(secret());}
export async function readSession(){const c=await cookies();const token=c.get('qf_session')?.value;if(!token)return null;try{return (await jwtVerify(token,secret())).payload as unknown as Session}catch{return null}}
export async function requireRole(roles:Session['role'][]){const s=await readSession();if(!s||!roles.includes(s.role))throw new Error('UNAUTHORIZED');return s}
export function authError(e:unknown){return NextResponse.json({ok:false,error:e instanceof Error?e.message:'Request failed'},{status:e instanceof Error&&e.message==='UNAUTHORIZED'?401:400})}
