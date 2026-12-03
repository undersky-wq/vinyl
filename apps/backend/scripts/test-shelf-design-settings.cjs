const assert=require('node:assert/strict');
require('ts-node').register({transpileOnly:true});
const {AuthService}=require('../src/modules/auth/auth.service.ts');
const {UpdateAuthSettingsDto}=require('../src/modules/auth/dto/auth.dto.ts');
const {validate}=require('class-validator');
async function main(){
 const values=new Map();
 const prisma={appSetting:{findUnique:async({where})=>values.has(where.key)?{value:values.get(where.key)}:null,findMany:async({where})=>where.key.in.filter(key=>values.has(key)).map(key=>({key,value:values.get(key)})),upsert:async({where,update})=>values.set(where.key,update.value)},$transaction:operations=>Promise.all(operations)};
 const service=new AuthService(prisma,{}, {},{});
 let settings=await service.getSiteSettings();
 for(const key of ['shelfWaveEnabled','shelfSpinEnabled','shelfShuffleEnabled'])assert.equal(settings[key],true);
 assert.equal(settings.shelfShakeSensitivity,50);
 await service.updateAuthSettings({shelfShakeSensitivity:0});assert.equal((await service.getSiteSettings()).shelfShakeSensitivity,0);
 await service.updateAuthSettings({shelfShakeSensitivity:100});assert.equal((await service.getSiteSettings()).shelfShakeSensitivity,100);
 await service.updateAuthSettings({shelfWaveEnabled:false,shelfSpinEnabled:false});
 settings=await service.getSiteSettings();assert.equal(settings.shelfWaveEnabled,false);assert.equal(settings.shelfSpinEnabled,false);assert.equal(settings.shelfShuffleEnabled,true);
 await service.updateAuthSettings({shelfShuffleEnabled:false});settings=await service.getSiteSettings();assert.equal(settings.shelfWaveEnabled,false);assert.equal(settings.shelfShuffleEnabled,false);
 assert.equal(settings.shelfShakeSensitivity,100,'Other design patches retain sensitivity');
 for(const value of [-1,101,50.5,'50',NaN]){const dto=Object.assign(new UpdateAuthSettingsDto(),{shelfShakeSensitivity:value});assert.ok((await validate(dto)).length);}
 for(const value of [0,50,100]){const dto=Object.assign(new UpdateAuthSettingsDto(),{shelfShakeSensitivity:value});assert.equal((await validate(dto)).length,0);}
 values.set('shelfShakeSensitivity','broken');assert.equal((await service.getSiteSettings()).shelfShakeSensitivity,50);
 const bad=Object.assign(new UpdateAuthSettingsDto(),{shelfSpinEnabled:'false'});assert.ok((await validate(bad)).length);
 const valid=Object.assign(new UpdateAuthSettingsDto(),{shelfSpinEnabled:false});assert.equal((await validate(valid)).length,0);
 console.log('PASS: persisted design toggles, public defaults, independent patches and boolean validation');
 const djSettings=({djAutoKeyLock,djAutoGain,djAutoGainStrength})=>({djAutoKeyLock,djAutoGain,djAutoGainStrength});
 assert.deepEqual(djSettings(await service.getSiteSettings()),{djAutoKeyLock:false,djAutoGain:true,djAutoGainStrength:100});
 await service.updateAuthSettings({djAutoKeyLock:true,djAutoGain:false,djAutoGainStrength:50});
 assert.deepEqual(djSettings(await service.getSiteSettings()),{djAutoKeyLock:true,djAutoGain:false,djAutoGainStrength:50});
 await service.updateAuthSettings({djAutoGain:true});
 assert.deepEqual(djSettings(await service.getAuthSettings()),{djAutoKeyLock:true,djAutoGain:true,djAutoGainStrength:50});
 for(const candidate of [{djAutoGain:'false'},{djAutoKeyLock:1},{djAutoGainStrength:-1},{djAutoGainStrength:101},{djAutoGainStrength:2.5}]){
   assert.ok((await validate(Object.assign(new UpdateAuthSettingsDto(),candidate))).length);
 }
 for(const djAutoGainStrength of [0,50,100]){
   assert.equal((await validate(Object.assign(new UpdateAuthSettingsDto(),{djAutoGainStrength}))).length,0);
 }
 console.log('PASS: persisted DJ defaults and validation');
 assert.equal((await service.getSiteSettings()).allowGuestDj,false);
 await service.updateAuthSettings({allowGuestDj:true});
 await service.updateAuthSettings({djAutoGain:false});
 assert.equal((await service.getSiteSettings()).allowGuestDj,true);
 await service.updateAuthSettings({allowGuestDj:false});
 assert.equal((await service.getAuthSettings()).allowGuestDj,false);
 assert.ok((await validate(Object.assign(new UpdateAuthSettingsDto(),{allowGuestDj:'true'}))).length);
 console.log('PASS: guest DJ setting is opt-in, independent and boolean');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
