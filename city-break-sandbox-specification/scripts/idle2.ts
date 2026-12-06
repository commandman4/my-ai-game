// @ts-nocheck
import RAPIER from '@dimforge/rapier3d-compat';
await RAPIER.init();
const mk = (n, mode) => {
  const w = new RAPIER.World({x:0,y:-10,z:0});
  const fixed = mode==='body' ? w.createRigidBody(RAPIER.RigidBodyDesc.fixed()) : null;
  for (let i=0;i<n;i++){ const d=RAPIER.ColliderDesc.cuboid(1,1,1).setTranslation((i%100)*3-150, 1, Math.floor(i/100)*3-150); w.createCollider(d, fixed||undefined); }
  const b=w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0,50,0)); w.createCollider(RAPIER.ColliderDesc.cuboid(1,1,1),b);
  for(let i=0;i<400;i++) w.step();
  let sum=0; for(let i=0;i<100;i++){const s=performance.now(); w.step(); sum+=performance.now()-s;}
  console.log(n, mode, 'avg ms', (sum/100).toFixed(3), 'asleep', b.isSleeping());
};
mk(100,'none'); mk(10000,'none'); mk(10000,'body'); mk(3000,'none');
