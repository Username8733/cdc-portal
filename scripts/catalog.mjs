// Input: an official Enterprise ATT&CK STIX 2.1 bundle. Retain metadata only.
import fs from "node:fs"
import {createHash} from "node:crypto"
const bytes=fs.readFileSync(process.argv[2])
const {objects}=JSON.parse(bytes)
const collection=objects.find(o=>o.type==="x-mitre-collection"&&o.name==="Enterprise ATT&CK")
if(!collection)throw Error("Expected Enterprise ATT&CK")
const version=collection.x_mitre_version
const entries=new Map()
for(const x of objects.filter(o=>["attack-pattern","x-mitre-tactic"].includes(o.type))){
 const code=x.external_references?.find(r=>r.source_name==="mitre-attack")?.external_id
 if(!/^T(A)?[0-9]{4}(\.[0-9]{3})?$/.test(code))continue
 entries.set(x.id,{code,name:x.name,deprecated:!!(x.revoked||x.x_mitre_deprecated),tactics:x.kill_chain_phases?.map(p=>p.phase_name)||[],slug:x.x_mitre_shortname,relations:[]})
}
for(const x of objects.filter(o=>o.type==="relationship")){
 const a=entries.get(x.source_ref),b=entries.get(x.target_ref)
 if(a&&b)a.relations.push([x.relationship_type,b.code])
}
if(entries.size<500)throw Error("Incomplete dataset")
const file="enterprise/attack.json"
fs.writeFileSync(file+".tmp",JSON.stringify({version,updated:collection.modified,digest:createHash("sha256").update(bytes).digest("hex"),entries:[...entries.values()]})+"\n")
fs.renameSync(file+".tmp",file)
console.log(version,entries.size)
