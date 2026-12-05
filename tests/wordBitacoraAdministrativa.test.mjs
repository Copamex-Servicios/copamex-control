// Archivos y Supabase simulados. No consulta datos remotos.
import test, { before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { readFileSync } from 'node:fs'
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const logo=new Uint8Array(readFileSync(new URL('../src/assets/plantillas/logo-relevantes.png',import.meta.url)))
const plantilla=JSON.parse(readFileSync(new URL('../src/assets/plantillas/relevantes.json',import.meta.url),'utf8'))
const fila=(n,area='ptar')=>({id:id(n),area,actividad:`Actividad ${n}`,fecha:'2026-11-05',creado_en:`2026-11-05T12:00:${String(n%60).padStart(2,'0')}Z`,actualizado_en:'2026-11-05T12:02:00Z',revision:0})
const reporte=()=>({mes:'2026-11',areas:[{area:'ptar',nombre:'PTAR',actividades:[fila(1),fila(2)]},{area:'calderas',nombre:'Calderas',actividades:[fila(3,'calderas')]},{area:'obra_civil',nombre:'Obra Civil',actividades:[]}]})
function unzip(bytes){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),d=new TextDecoder(),files={}
 for(let p=0;v.getUint32(p,true)===0x04034b50;){
  const n=v.getUint16(p+26,true),e=v.getUint16(p+28,true),size=v.getUint32(p+18,true),start=p+30+n+e,data=bytes.slice(start,start+size)
  let crc=0xffffffff;for(const b of data){crc^=b;for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
  assert.equal((crc^0xffffffff)>>>0,v.getUint32(p+14,true),'CRC válido')
  files[d.decode(bytes.slice(p+30,p+30+n))]=data;p=start+size
 }
 return files
}
let server,crear,servicio,indicadores,store,consultas,filas,meses,fetchAnterior=globalThis.fetch,logoError=false
function sesion(rol='admin',cuenta=id(900)){store.setState({estado:'autenticado',perfil:{id:cuenta,nombre:'Prueba',rol,activo:true},sesion:{user:{id:cuenta}}})}
before(async()=>{
 globalThis.__wordBA={rpc(nombre,p){consultas.push({nombre,p});const ejecutar=async signal=>{
  signal?.throwIfAborted()
  if(nombre==='consultar_indicadores_relevantes'){
   const mes=p.p_mes.slice(0,7)
   return {data:{actual:meses.get(mes)??null,anterior:p.p_incluir_anterior ? meses.get(indicadores.periodoAnterior(mes))??null : null},error:null}
  }
  if(nombre==='guardar_indicadores_relevantes'){
   const mes=p.p_mes.slice(0,7),actual=meses.get(mes)
   if((actual?.revision??null)!==p.p_revision)return {data:null,error:{code:'40001'}}
   const data={revision:(actual?.revision??0)+1,valores:{...actual?.valores,...p.p_valores}}
   meses.set(mes,data);return {data,error:null}
  }
  if(nombre==='eliminar_indicadores_relevantes'){
   const mes=p.p_mes.slice(0,7),actual=meses.get(mes)
   if(actual?.revision!==p.p_revision||!Object.keys(actual.valores).length)return {data:null,error:{code:'40001'}}
   meses.set(mes,{revision:actual.revision+1,valores:{}});return {data:true,error:null}
  }
  assert.equal(nombre,'consultar_bitacora_administrativa')
  const elegidas=filas.filter(f=>p.p_area==='todas'||f.area===p.p_area)
  const start=p.p_antes_id?elegidas.findIndex(f=>f.id===p.p_antes_id)+1:0
  return {data:{filas:elegidas.slice(start,start+25),mas:start+25<elegidas.length,mes:p.p_mes,ahora:'2026-11-05T12:02:00Z',version:'2026-11-05T12:02:00Z'},error:null}
 };return {abortSignal:ejecutar,then:(resolve,reject)=>ejecutar().then(resolve,reject)}}}
 server=await createServer({configFile:false,envDir:false,cacheDir:'.tmp/vite-tests/word-bitacora',server:{middlewareMode:true,hmr:false},plugins:[{name:'word-bitacora-sin-remoto',enforce:'pre',resolveId(n){if(/(^|\/)supabase(?:\.ts)?$/.test(n)&&!n.startsWith('@'))return '\0word-ba-supabase'},load(n){if(n==='\0word-ba-supabase')return 'export const supabase=globalThis.__wordBA'}}]})
 store=(await server.ssrLoadModule('/src/stores/authStore.ts')).useAuthStore
 crear=(await server.ssrLoadModule('/src/lib/docxBitacoraAdministrativa.ts')).crearDocxBitacoraAdministrativa
 servicio=await server.ssrLoadModule('/src/lib/exportarBitacoraAdministrativa.ts')
 indicadores={
  ...await server.ssrLoadModule('/src/lib/guardarIndicadoresRelevantes.ts'),
  ...await server.ssrLoadModule('/src/lib/indicadoresMensualesRelevantes.ts'),
 }
})
after(async()=>{await server?.close();globalThis.fetch=fetchAnterior;delete globalThis.__wordBA})
beforeEach(()=>{
 store.setState({estado:'sin-sesion',perfil:null,sesion:null});sesion();consultas=[];logoError=false
 filas=Array.from({length:58},(_,i)=>fila(58-i,['ptar','calderas','obra_civil'][i%3]))
 meses=new Map([['2026-10',{revision:1,valores:{agua_total:'280913'}}]])
 globalThis.fetch=async entrada=>String(entrada).includes('logo-relevantes')
  ?new Response(logoError?null:logo,{status:logoError?404:200})
  :new Response(JSON.stringify(plantilla),{status:200,headers:{'Content-Type':'application/json'}})
})
test('DOCX real editable: logo, mes, secciones y viñetas con solo el día',()=>{
 const files=unzip(crear(reporte(),logo,plantilla)),xml=new TextDecoder().decode(files['word/document.xml'])
 assert.equal(Object.keys(files).length,19);assert.deepEqual(files['word/media/image1.png'],logo)
 for(const texto of ['RELEVANTES SERVICIOS-ENERGETICOS','Noviembre','Servicios y energéticos','PTAR','Calderas y compresores','Obra Civil','El día 05, actividad 1','Sin actividades.'])assert.ok(xml.replace(/<[^>]*>/g,'').includes(texto),texto)
 assert.ok(new TextDecoder().decode(files['word/header1.xml']).includes('COINSA Noviembre-2026'))
 assert.ok(!xml.includes('Bitácora administrativa'));assert.ok(!xml.includes('Lorem ipsum'))
 assert.equal((xml.match(/<w:tbl>/g)||[]).length,0);assert.equal((xml.match(/<w:numPr>/g)||[]).length,3);assert.ok(xml.includes('El día 05, actividad 1'));assert.ok(!xml.includes('05/11/2026'))
 assert.ok(new TextDecoder().decode(files['word/numbering.xml']).includes('w:numFmt w:val="bullet"'));
 assert.ok(!xml.includes('12:00'));assert.ok(!xml.includes('creado_por'));assert.ok(!xml.includes(id(1)))
 assert.ok(new TextDecoder().decode(files['word/styles.xml']).includes('w:styleId="Ttulo4"'))
 assert.ok(!new TextDecoder().decode(files['word/_rels/document.xml.rels']).includes('TargetMode="External"'))
})
test('conserva texto largo, saltos, acentos y caracteres XML sin insertar instrucciones',()=>{
 const r=reporte(),texto='Árbol & revisión <equipo> "A"\n\n'+'Texto extenso '.repeat(600)+'</w:t><w:instrText>PRUEBA</w:instrText>'
 r.areas[0].actividades[0].actividad=texto
 const xml=new TextDecoder().decode(unzip(crear(r,logo,plantilla))['word/document.xml'])
 assert.ok(xml.includes('árbol &amp; revisión &lt;equipo&gt; &quot;a&quot;'));assert.ok(xml.includes('&lt;/w:t&gt;'))
 assert.ok(!xml.includes('<w:instrText>PRUEBA'));assert.equal((xml.match(/texto extenso /g)||[]).length,600)
 assert.ok(xml.includes('<w:t xml:space="preserve"></w:t>'))
})
test('rechaza datos repetidos, áreas mezcladas y registros de otro mes',()=>{
 const r=reporte();r.areas[0].actividades.push(r.areas[0].actividades[0]);assert.throws(()=>crear(r,logo,plantilla),/repetidas/)
 const otro=reporte();otro.areas[0].actividades[0].area='calderas';assert.throws(()=>crear(otro,logo,plantilla))
 const mes=reporte();mes.areas[0].actividades[0].fecha='2026-12-01';assert.throws(()=>crear(mes,logo,plantilla))
 assert.throws(()=>crear(reporte(),new Uint8Array(),plantilla),/logo/)
})
test('exporta las tres páginas del mes y todas las áreas sin depender de las 25 visibles',async()=>{
 const archivo=await servicio.prepararWordBitacora('2026-11','todas',new AbortController().signal)
 assert.equal(consultas.filter(c=>c.nombre==='consultar_bitacora_administrativa').length,3)
 assert.deepEqual(consultas.filter(c=>c.nombre==='consultar_indicadores_relevantes').map(c=>c.p),
  [{p_mes:'2026-11-01',p_incluir_anterior:true}])
 assert.equal(archivo.nombre,'Relevantes servicios noviembre 2026.docx')
 assert.equal(archivo.blob.type,'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
 const xml=new TextDecoder().decode(unzip(new Uint8Array(await archivo.blob.arrayBuffer()))['word/document.xml'])
 assert.equal((xml.match(/>El día \d{2}, actividad \d+<\/w:t>/g)||[]).length,58)
 assert.match(xml,/:2026-10:anterior:agua_total"[^]*?280,913/)
})
test('respeta área seleccionada y documentos mensuales sin actividades',async()=>{
 const uno=await servicio.prepararWordBitacora('2026-11','ptar',new AbortController().signal)
 assert.equal(uno.nombre,'Relevantes servicios noviembre 2026 - PTAR.docx')
 let xml=new TextDecoder().decode(unzip(new Uint8Array(await uno.blob.arrayBuffer()))['word/document.xml'])
 assert.ok(xml.includes('PTAR'));assert.ok(!xml.includes('Obra Civil'));assert.ok(!xml.includes('Calderas'))
 assert.ok(!xml.includes('copamex.relevantes.v1'))
 assert.ok(!consultas.some(c=>c.nombre==='consultar_indicadores_relevantes'))
 filas=[]
 const vacio=await servicio.prepararWordBitacora('2026-11','todas',new AbortController().signal)
 xml=new TextDecoder().decode(unzip(new Uint8Array(await vacio.blob.arrayBuffer()))['word/document.xml'])
 assert.equal((xml.match(/Sin actividades\./g)||[]).length,3)
})
test('guarda el mes reportado y reutiliza los datos en el siguiente Word',async()=>{
 filas=[]
 const inicial=await indicadores.consultarIndicadoresRelevantes('2026-11')
 assert.equal(inicial.actual,null)
 const guardado=await indicadores.guardarIndicadoresRelevantes('2026-11',{agua_total:'279377',agua_pemex:'0',vapor_impacto:null},null)
 assert.deepEqual(guardado,{revision:1,valores:{agua_total:'279377',agua_pemex:'0'}})
 assert.deepEqual(consultas.at(-1).p,{p_mes:'2026-11-01',p_revision:null,p_valores:{agua_total:'279377',agua_pemex:'0'}})
 await assert.rejects(indicadores.guardarIndicadoresRelevantes('2026-11',{agua_total:'279000'},null),/cambiaron/)
 const correccion=await indicadores.guardarIndicadoresRelevantes('2026-11',{agua_total:'279000',agua_pemex:null},1)
 assert.deepEqual(correccion,{revision:2,valores:{agua_total:'279000',agua_pemex:'0'}})
 assert.equal(meses.get('2026-10').valores.agua_total,'280913')
 sesion()
 assert.deepEqual((await indicadores.consultarIndicadoresRelevantes('2026-11')).actual,correccion)
 const archivo=await servicio.prepararWordBitacora('2026-12','todas',new AbortController().signal)
 assert.equal(archivo.nombre,'Relevantes servicios diciembre 2026.docx')
 const xml=new TextDecoder().decode(unzip(new Uint8Array(await archivo.blob.arrayBuffer()))['word/document.xml'])
 assert.match(xml,/:2026-11:anterior:agua_total"[^]*?279,000/)
 assert.match(xml,/:2026-12:actual:agua_total"[^]*?>--<\/w:t>/)
 sesion('calderas')
 const peticiones=consultas.length
 await assert.rejects(indicadores.consultarIndicadoresRelevantes('2026-11'),/permiso/)
 await assert.rejects(indicadores.guardarIndicadoresRelevantes('2026-11',{agua_pemex:'0'},2),/permiso/)
 assert.equal(consultas.length,peticiones)
})
test('elimina solo el mes confirmado, protege revisiones y permite volver a importar',async()=>{
 filas=[]
 await indicadores.guardarIndicadoresRelevantes('2026-11',{agua_total:'279377'},null)
 await assert.rejects(indicadores.eliminarIndicadoresRelevantes('2026-11',2),/cambiaron/)
 assert.equal((await indicadores.consultarIndicadoresRelevantes('2026-11')).actual.valores.agua_total,'279377')
 await indicadores.eliminarIndicadoresRelevantes('2026-11',1)
 assert.deepEqual(await indicadores.consultarIndicadoresRelevantes('2026-11',true),
  {actual:null,anterior:{revision:1,valores:{agua_total:'280913'}},revisionActual:2})
 const archivo=await servicio.prepararWordBitacora('2026-12','todas',new AbortController().signal)
 const xml=new TextDecoder().decode(unzip(new Uint8Array(await archivo.blob.arrayBuffer()))['word/document.xml'])
 assert.doesNotMatch(xml,/279,377/)
 await assert.rejects(indicadores.guardarIndicadoresRelevantes('2026-11',{agua_total:'279377'},1),/cambiaron/)
 await indicadores.guardarIndicadoresRelevantes('2026-11',{agua_total:'300100'},2)
 await assert.rejects(indicadores.eliminarIndicadoresRelevantes('2026-11',1),/cambiaron/)
 sesion('ptar')
 const peticiones=consultas.length
 await assert.rejects(indicadores.eliminarIndicadoresRelevantes('2026-11',3),/permiso/)
 assert.equal(consultas.length,peticiones)
})
test('informe completo conserva estructura, campos por periodo y compatibilidad moderna de Word',()=>{
 const r=reporte();r.mes='2027-01'
 for(const area of r.areas) for(const f of area.actividades) f.fecha='2027-01-05'
 const files=unzip(crear(r,logo,plantilla,{actual:{agua_pemex:'0',vapor_impacto:'-719571.51'},anterior:{agua_total:'280913'}}))
 const xml=new TextDecoder().decode(files['word/document.xml'])
 assert.equal((xml.match(/<w:tbl>/g)||[]).length,3)
 assert.equal((xml.match(/<w:sdt>/g)||[]).length,34)
 assert.equal((xml.match(/<w15:appearance w15:val="hidden"\/>/g)||[]).length,34)
 assert.equal((xml.match(/<w:lock w:val="sdtLocked"\/>/g)||[]).length,20)
 assert.equal((xml.match(/<w:lock w:val="sdtContentLocked"\/>/g)||[]).length,14)
 assert.equal((xml.match(/>--<\/w:t>/g)||[]).length,18)
 assert.match(xml,/:actual:agua_pemex"[\s\S]*?<w:t xml:space="preserve">0<\/w:t>/)
 assert.ok(xml.indexOf('La operación de la planta de Ultrafiltración') < xml.indexOf('El día 05'))
 assert.ok(xml.indexOf('Obra Civil') < xml.indexOf('Efluente ESSITY:'))
 assert.ok(xml.indexOf('Enero 2027') < xml.indexOf('Diciembre 2026'))
 assert.ok(xml.includes('copamex.relevantes.v1:2027-01:actual:agua_pemex'))
 assert.ok(xml.includes('copamex.relevantes.v1:2026-12:anterior:agua_total'))
 assert.ok(xml.includes('280,913'))
 assert.ok(xml.includes('-$719,571.51'))
 assert.match(new TextDecoder().decode(files['word/settings.xml']),/w:name="compatibilityMode"[^>]*w:val="15"/)
})
test('el informe une títulos, introducción, filas y total sin saltos fijos',()=>{
 const files=unzip(crear(reporte(),logo,plantilla,{}))
 const xml=new TextDecoder().decode(files['word/document.xml'])
 const resumen=xml.slice(xml.indexOf('Efluente ESSITY:'))
 const [agua,total,calderas]=[...resumen.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)].map(x=>x[0])
 for(const tabla of [agua,total]) {
  const bordes=tabla.match(/<w:tblBorders>[\s\S]*?<\/w:tblBorders>/)?.[0] ?? ''
  for(const lado of ['top','left','bottom','right','insideH','insideV']) {
   assert.ok(bordes.includes(`<w:${lado} w:val="single"`), `borde de COINSA: ${lado}`)
  }
 }
 assert.equal((agua.match(/<w:keepNext\/>/g)||[]).length,12,'todas las filas de agua se unen al total')
 assert.equal((total.match(/<w:keepNext\/>/g)||[]).length,0,'el total cierra el bloque')
 assert.equal((calderas.match(/<w:keepNext\/>/g)||[]).length,6,'las dos primeras filas de Calderas se unen a la última')
 const parrafos=[...resumen.matchAll(/<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>/g)].map(x=>x[0])
 for(const texto of ['Suministro de Agua a COINSA:', 'La mezcla de agua del mes fue:', 'Calderas:']) {
  assert.match(parrafos.find(p=>p.includes(texto)) ?? '',/<w:keepNext\/>/)
 }
 assert.doesNotMatch(resumen,/<w:pageBreakBefore|<w:br\b[^>]*w:type="page"/)
})
test('los indicadores distinguen vacíos, ceros, agrupaciones, precisión y signo',async()=>{
 const {leerValorIndicador,periodoAnterior}=await server.ssrLoadModule('/src/lib/indicadoresMensualesRelevantes.ts')
 assert.equal(periodoAnterior('2027-01'),'2026-12')
 assert.equal(leerValorIndicador('vapor_impacto','$\u00a0'),null)
 assert.equal(leerValorIndicador('agua_total','__'),null)
 assert.equal(leerValorIndicador('vapor_impacto','$__'),null)
 assert.equal(leerValorIndicador('energia_sentido','__'),null)
 assert.equal(leerValorIndicador('agua_total','--'),null)
 assert.equal(leerValorIndicador('vapor_impacto','$--'),null)
 assert.equal(leerValorIndicador('energia_sentido','--'),null)
 assert.throws(()=>leerValorIndicador('agua_total','12__'),/agrupaciones/)
 assert.equal(leerValorIndicador('agua_pemex','0'),'0')
 assert.equal(leerValorIndicador('vapor_impacto','-$719,571.51'),'-719571.51')
 assert.equal(leerValorIndicador('gas_precio','2.5134'),'2.5134')
 assert.equal(leerValorIndicador('mezcla_ptar_pct','70.25 %'),'70.25')
 assert.equal(leerValorIndicador('energia_sentido','Incremento'),'incremento')
 assert.throws(()=>leerValorIndicador('agua_total','1,50'),/agrupaciones/)
 assert.throws(()=>leerValorIndicador('mezcla_ptar_pct','100.01'),/entre 0 y 100/)
 assert.throws(()=>leerValorIndicador('gas_precio','2.51349'),/decimales/)
})
test('solo Administración exporta; cancelación, error de logo y cambio de cuenta no descargan',async()=>{
 for(const rol of ['calderas','ptar','calidad']){sesion(rol);await assert.rejects(servicio.prepararWordBitacora('2026-11','todas',new AbortController().signal))}
 assert.equal(consultas.length,0);sesion();const c=new AbortController();c.abort()
 await assert.rejects(servicio.prepararWordBitacora('2026-11','todas',c.signal))
 logoError=true;await assert.rejects(servicio.prepararWordBitacora('2026-11','todas',new AbortController().signal),/logo/)
 logoError=false;const archivo=await servicio.prepararWordBitacora('2026-11','todas',new AbortController().signal)
 sesion('admin',id(901));assert.throws(()=>servicio.descargarWordBitacora(archivo),/cuenta cambió/)
})
