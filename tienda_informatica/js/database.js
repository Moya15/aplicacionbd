'use strict';
// Motor SQLite y persistencia de la imagen binaria completa en IndexedDB.
window.Database = (() => {
  const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.11.0/';
  const SCHEMA = `
CREATE TABLE IF NOT EXISTS clientes (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 nombre TEXT NOT NULL,
 correo_electronico TEXT NOT NULL UNIQUE,
 telefono TEXT
);
CREATE TABLE IF NOT EXISTS proveedores (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 nombre TEXT NOT NULL,
 telefono TEXT
);
CREATE TABLE IF NOT EXISTS productos (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 nombre TEXT NOT NULL,
 precio NUMERIC(10,2) NOT NULL CHECK(typeof(precio) IN ('integer','real') AND precio >= 0 AND precio <= 99999999.99 AND round(precio,2)=precio),
 unidades_disponibles INTEGER NOT NULL CHECK(typeof(unidades_disponibles)='integer' AND unidades_disponibles BETWEEN 0 AND 2147483647),
 proveedor_id INTEGER NOT NULL REFERENCES proveedores(id) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS ventas (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 fecha_venta TEXT NOT NULL,
 cliente_id INTEGER NOT NULL REFERENCES clientes(id) ON DELETE RESTRICT,
 producto_id INTEGER NOT NULL REFERENCES productos(id) ON DELETE RESTRICT,
 cantidad INTEGER NOT NULL CHECK(typeof(cantidad)='integer' AND cantidad BETWEEN 1 AND 2147483647),
 precio_unitario NUMERIC(10,2) NOT NULL CHECK(typeof(precio_unitario) IN ('integer','real') AND precio_unitario >= 0 AND precio_unitario <= 99999999.99 AND round(precio_unitario,2)=precio_unitario)
);`;
  let SQL, db, storage, busy = false, revision = 0;
  const key = 'tienda:' + location.pathname;
  function foreignKeys(){db.run('PRAGMA foreign_keys = ON'); if(db.exec('PRAGMA foreign_keys')[0].values[0][0]!==1) throw Error('No se pudieron activar las claves ajenas.');}
  function snapshot(){try{return db.export();}finally{foreignKeys();}}
  function openStorage(){return new Promise((resolve,reject)=>{
    const request=indexedDB.open('inventa-sqlite-v1',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('bases');
    request.onsuccess=()=>resolve(request.result); request.onerror=()=>reject(request.error); request.onblocked=()=>reject(Error('IndexedDB está bloqueada. Cierra las otras pestañas.'));
  });}
  function load(){return new Promise((resolve,reject)=>{const tx=storage.transaction('bases','readonly');const request=tx.objectStore('bases').get(key); request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);tx.onabort=()=>reject(tx.error);});}
  // Comparación de revisiones dentro de la misma transacción: evita sobrescribir cambios de otra pestaña.
  function persist(bytes){return new Promise((resolve,reject)=>{
    const tx=storage.transaction('bases','readwrite');const store=tx.objectStore('bases');const request=store.get(key);let conflict=false;
    request.onsuccess=()=>{const current=request.result; if((current?.revision||0)!==revision){conflict=true;tx.abort();return;}store.put({bytes,revision:revision+1},key);};
    tx.oncomplete=()=>{revision++;resolve();};tx.onabort=()=>reject(conflict?Error('Otra pestaña ha modificado los datos. Recarga la página antes de continuar.'):tx.error||Error('No se pudo guardar en IndexedDB.'));tx.onerror=()=>{};
  });}
  async function init(){
    if(typeof initSqlJs!=='function') throw Error('No se pudo cargar sql.js. Comprueba tu conexión a Internet y vuelve a abrir la página.');
    SQL=await initSqlJs({locateFile:file=>CDN+file});
    storage=await openStorage();const saved=await load();revision=saved?.revision||0;
    db=saved?new SQL.Database(new Uint8Array(saved.bytes)):new SQL.Database();foreignKeys();db.run(SCHEMA);
    if(!saved)await persist(snapshot());
  }
  function query(sql,params=[]){const stmt=db.prepare(sql);try{stmt.bind(params);const result=[];while(stmt.step())result.push(stmt.getAsObject());return result;}finally{stmt.free();}}
  async function write(sql,params=[]){
    if(busy)throw Error('Hay una operación en curso.');busy=true;let before;
    try{before=snapshot();db.run('BEGIN');try{db.run(sql,params);db.run('COMMIT');}catch(e){db.run('ROLLBACK');throw e;}await persist(snapshot());}
    catch(e){if(before){db.close();db=new SQL.Database(before);foreignKeys();}throw e;}finally{busy=false;}
  }
  function backup(){if(busy)throw Error('Espera a que termine el guardado.');return snapshot();}
  return {init,query,write,backup};
})();
