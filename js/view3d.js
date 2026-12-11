// Three.js 3D view: folded/unfolding polyhedron with a trackball camera.
import * as THREE from 'three';
import { TrackballControls } from 'three/addons/controls/TrackballControls.js';
import { placedFaces } from './unfold.js';
import { applyLinear } from './geom.js';

const CUT_COLOR = new THREE.Color('#d62828');
const HINGE_COLOR = new THREE.Color('#333333');
const HOVER_COLOR = new THREE.Color('#ffd400');

export class View3D {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(window.devicePixelRatio);
    container.appendChild(this.renderer.domElement);

    this.renderer.setClearColor(0xeef0f3, 1);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
    this.camera.position.set(3, 3.5, 4.5);
    this.scene.add(this.camera);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(1, 2, 3);
    this.camera.add(key); // light follows the camera

    this.controls = new TrackballControls(this.camera, this.renderer.domElement);
    this.controls.rotateSpeed = 3.0;
    this.controls.zoomSpeed = 1.2;
    this.controls.panSpeed = 0.8;
    this.controls.staticMoving = true;

    this.grid = new THREE.GridHelper(2, 20, 0xc4c8ce, 0xd8dbe0);
    this.grid.position.y = -0.002;
    this.scene.add(this.grid);

    this.faceMat = new THREE.MeshPhongMaterial({
      vertexColors: true, side: THREE.DoubleSide, flatShading: true, shininess: 20,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    });
    this.lineMat = new THREE.LineBasicMaterial({ vertexColors: true });
    this.faceMesh = null;
    this.lines = null;
    this.arrow = null;
    this.hoverFace = -1;

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    const loop = () => { this.controls.update(); this.renderer.render(this.scene, this.camera); requestAnimationFrame(loop); };
    loop();
  }

  resize() {
    const w = this.container.clientWidth || 1, h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.controls.handleResize();
  }

  /** model: { mesh, unf, isCut, faceColors: [[r,g,b]], highlight: Set<face> } */
  setModel(model) {
    this.setTree(null); // the old overlay belongs to the previous mesh
    this.model = model;
    const { mesh } = model;
    for (const o of [this.faceMesh, this.lines]) if (o) { this.scene.remove(o); o.geometry.dispose(); }
    let tris = 0, segs = 0;
    for (const f of mesh.faces) { tris += f.length - 2; segs += f.length; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris * 9), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(tris * 9), 3));
    this.faceMesh = new THREE.Mesh(g, this.faceMat);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(segs * 6), 3));
    lg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(segs * 6), 3));
    this.lines = new THREE.LineSegments(lg, this.lineMat);
    this.scene.add(this.faceMesh, this.lines);
    this.updateColors();
    this.setTime(this.t ?? 0);
  }

  updateColors() {
    const { mesh, isCut, faceColors, highlight } = this.model;
    const col = this.faceMesh.geometry.attributes.color.array;
    let k = 0;
    const red = [0.9, 0.25, 0.25];
    mesh.faces.forEach((f, fi) => {
      let c = faceColors[fi];
      if (highlight && highlight.has(fi)) c = red;
      if (fi === this.hoverFace) c = HOVER_COLOR.toArray();
      for (let i = 0; i < (f.length - 2) * 3; i++) { col[k++] = c[0]; col[k++] = c[1]; col[k++] = c[2]; }
    });
    this.faceMesh.geometry.attributes.color.needsUpdate = true;
    const lc = this.lines.geometry.attributes.color.array;
    k = 0;
    mesh.faces.forEach((f, fi) => f.forEach((_, i) => {
      const c = isCut[mesh.faceEdges[fi][i]] ? CUT_COLOR : HINGE_COLOR;
      for (let r = 0; r < 2; r++) { lc[k++] = c.r; lc[k++] = c.g; lc[k++] = c.b; }
    }));
    this.lines.geometry.attributes.color.needsUpdate = true;
  }

  /** Tree overlay: tubes along the cut-tree (red) and/or keep-tree (blue), root marked by a sphere. */
  setTree(info) {
    this.tree = info;
    if (this.treeGroup) {
      this.scene.remove(this.treeGroup);
      this.treeGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
      this.treeGroup = null;
    }
    if (!info || !this.model) return;
    const { mesh } = this.model;
    let L = 0;
    for (const e of mesh.edges) { const a = mesh.vertices[e.v[0]], b = mesh.vertices[e.v[1]]; L += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); }
    L /= mesh.edges.length;
    this.treeRadius = 0.035 * L;
    const g = new THREE.Group();
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 8, 1, false);
    const sph = new THREE.SphereGeometry(1, 16, 12);
    const cutMat = new THREE.MeshPhongMaterial({ color: 0xd62828 });
    const keepMat = new THREE.MeshPhongMaterial({ color: 0x1f5fd6 });
    const nCut = info.mode === 'cut' || info.mode === 'both' ? mesh.vertices.length - 1 : 0;
    const nKeep = info.mode === 'keep' || info.mode === 'both' ? 2 * (mesh.faces.length - 1) : 0;
    this.cutTubes = nCut ? new THREE.InstancedMesh(cyl, cutMat, nCut) : null;
    this.keepTubes = nKeep ? new THREE.InstancedMesh(cyl, keepMat, nKeep) : null;
    this.cutRoot = nCut && info.rootVertex >= 0 ? new THREE.Mesh(sph, cutMat) : null;
    this.keepRoot = nKeep ? new THREE.Mesh(sph, keepMat) : null;
    for (const o of [this.cutTubes, this.keepTubes, this.cutRoot, this.keepRoot]) if (o) g.add(o);
    this.treeGroup = g;
    this.scene.add(g);
  }

  updateTree(P) {
    if (!this.treeGroup) return;
    const { mesh, isCut } = this.model;
    const info = this.tree, r = this.treeRadius;
    const m4 = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0);
    const tube = (inst, k, a, b) => {
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
      const d = B.clone().sub(A), len = d.length();
      const q = new THREE.Quaternion().setFromUnitVectors(up, len > 0 ? d.clone().divideScalar(len) : up);
      m4.compose(A.add(B).multiplyScalar(0.5), q, new THREE.Vector3(r, Math.max(len, 1e-9), r));
      inst.setMatrixAt(k, m4);
    };
    const cen = (poly) => poly.reduce((s, p) => [s[0] + p[0] / poly.length, s[1] + p[1] / poly.length, s[2] + p[2] / poly.length], [0, 0, 0]);
    if (this.cutTubes) {
      let k = 0;
      mesh.edges.forEach((e, ei) => {
        if (!isCut[ei]) return;
        const f = e.f[0], fv = mesh.faces[f];
        tube(this.cutTubes, k++, P[f][fv.indexOf(e.v[0])], P[f][fv.indexOf(e.v[1])]);
      });
      this.cutTubes.instanceMatrix.needsUpdate = true;
      this.cutTubes.computeBoundingSphere();
      if (this.cutRoot) {
        const f = mesh.faces.findIndex((fv) => fv.includes(info.rootVertex));
        this.cutRoot.position.set(...P[f][mesh.faces[f].indexOf(info.rootVertex)]);
        this.cutRoot.scale.setScalar(r * 3);
      }
    }
    if (this.keepTubes) {
      let k = 0;
      mesh.faces.forEach((fv, g) => {
        const f = info.parent[g];
        if (f < 0) return;
        const i = mesh.faceEdges[g].indexOf(info.parentEdge[g]);
        const a = P[g][i], b = P[g][(i + 1) % fv.length];
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
        tube(this.keepTubes, k++, cen(P[g]), m);
        tube(this.keepTubes, k++, m, cen(P[f]));
      });
      this.keepTubes.instanceMatrix.needsUpdate = true;
      this.keepTubes.computeBoundingSphere();
      this.keepRoot.position.set(...cen(P[info.rootFace]));
      this.keepRoot.scale.setScalar(r * 3);
    }
  }

  setHover(fi) {
    if (fi === this.hoverFace || !this.model) return;
    this.hoverFace = fi;
    this.updateColors();
  }

  setTime(t) {
    this.t = t;
    if (!this.model) return;
    const P = placedFaces(this.model.mesh, this.model.unf, t);
    const pos = this.faceMesh.geometry.attributes.position.array;
    const lpos = this.lines.geometry.attributes.position.array;
    let k = 0, l = 0;
    for (const poly of P) {
      for (let i = 1; i + 1 < poly.length; i++) {
        for (const p of [poly[0], poly[i], poly[i + 1]]) { pos[k++] = p[0]; pos[k++] = p[1]; pos[k++] = p[2]; }
      }
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length];
        lpos[l++] = p[0]; lpos[l++] = p[1]; lpos[l++] = p[2]; lpos[l++] = q[0]; lpos[l++] = q[1]; lpos[l++] = q[2];
      }
    }
    const g = this.faceMesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.computeVertexNormals();
    g.computeBoundingSphere();
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.lines.geometry.computeBoundingSphere();
    this.updateTree(P);
  }

  /** Show direction c (mesh coordinates) as an arrow through the solid's centre at t = 0. */
  setArrow(c) {
    if (this.arrow) { this.scene.remove(this.arrow); this.arrow.dispose(); this.arrow = null; }
    if (!c || !this.model) return;
    const d = applyLinear(this.model.unf.place, c);
    const centre = placedFaces(this.model.mesh, this.model.unf, 0).flat().reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]);
    const n = this.model.mesh.faces.reduce((s, f) => s + f.length, 0);
    const o = new THREE.Vector3(centre[0] / n, centre[1] / n, centre[2] / n);
    const dir = new THREE.Vector3(...d).normalize();
    const len = 3.2;
    this.arrow = new THREE.ArrowHelper(dir, o.clone().addScaledVector(dir, -len / 2), len, 0x1f6feb, 0.2, 0.1);
    this.scene.add(this.arrow);
  }

  /** Unit vector from the camera target towards the camera, in mesh coordinates. */
  viewDirection() {
    const v = this.camera.position.clone().sub(this.controls.target).normalize();
    const M = this.model.unf.place; // rotation part is orthogonal: inverse = transpose
    return [M[0] * v.x + M[4] * v.y + M[8] * v.z, M[1] * v.x + M[5] * v.y + M[9] * v.z, M[2] * v.x + M[6] * v.y + M[10] * v.z];
  }

  /** Back to the initial camera orientation (fit() then frames the model). */
  resetCamera() {
    this.controls.reset();
    this.camera.up.set(0, 1, 0);
    this.camera.position.set(3, 3.5, 4.5);
    this.controls.target.set(0, 0, 0);
    this.camera.lookAt(0, 0, 0);
  }

  /** Frame both the folded solid and the flat net. */
  fit() {
    if (!this.model) return;
    const pts = [...placedFaces(this.model.mesh, this.model.unf, 0).flat(), ...placedFaces(this.model.mesh, this.model.unf, 1).flat()];
    const box = new THREE.Box3().setFromPoints(pts.map((p) => new THREE.Vector3(...p)));
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    if (dir.lengthSq() < 0.5) dir.set(0.45, 0.65, 0.6).normalize();
    const halfFov = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const d = sphere.radius / Math.sin(Math.min(halfFov, Math.atan(Math.tan(halfFov) * this.camera.aspect))) * 0.95;
    this.controls.target.copy(sphere.center);
    this.camera.position.copy(sphere.center).addScaledVector(dir, d);
    this.camera.near = d / 100; this.camera.far = d * 100;
    this.camera.updateProjectionMatrix();
    this.grid.scale.setScalar(sphere.radius * 1.6);
    this.grid.position.x = sphere.center.x; this.grid.position.z = sphere.center.z;
  }
}
