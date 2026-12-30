import * as T from 'three';
import { buildCan, canRadius, canReflections } from './can';
import { readGLB } from './glb';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { printable, sample, shots, type Part, type Shot } from './document';

const rad = Math.PI / 180;
const tau = Math.PI * 2;
const silver = () =>
    new T.MeshStandardMaterial({ color: 0xd8dde0, roughness: 0.26, metalness: 0.86 });
const dark = () =>
    new T.MeshStandardMaterial({ color: 0x23252b, roughness: 0.33, metalness: 0.25 });
function build(part: Part, reflection?: T.Texture) {
    const group = new T.Group();
    group.name = part.id;
    const body = new T.MeshStandardMaterial();
    function mesh<G extends T.BufferGeometry>(geometry: G, mat = body, y = 0) {
        if (reflection) {
            mat.envMap = reflection;
            mat.envMapIntensity = 0.65;
        }
        const obj = new T.Mesh(geometry, mat);
        obj.position.y = y;
        obj.castShadow = true;
        obj.receiveShadow = true;
        group.add(obj);
        return obj;
    }
    const cylinder = (radius: number, height: number, y: number, m = body) =>
        mesh(new T.CylinderGeometry(radius, radius, height, 72), m, y);
    function ring(radius: number, width: number, y: number, m = body) {
        const obj = mesh(new T.TorusGeometry(radius, width, 12, 80), m, y);
        obj.rotation.x = Math.PI / 2;
        return obj;
    }
    function lathe(profile: number[][]) {
        return mesh(
            new T.LatheGeometry(
                profile.map(([x, y]) => new T.Vector2(x, y)),
                96,
            ),
        );
    }
    let surface: T.MeshStandardMaterial | undefined;
    let label: T.CanvasTexture | undefined;
    if (part.kind === 'Mesh') {
        mesh(readGLB(part.source!).geometry);
        body.side = T.DoubleSide;
    } else if (part.kind === 'Can') {
        buildCan(mesh);
    } else if (part.kind === 'Bottle') {
        lathe([
            [0, -1.35],
            [0.5, -1.35],
            [0.56, -1.33],
            [0.6, -1.27],
            [0.6, 0.39],
            [0.59, 0.45],
            [0.55, 0.52],
            [0.34, 0.72],
            [0.26, 0.85],
            [0.26, 1.15],
            [0, 1.15],
        ]);
        const cap = dark();
        cylinder(0.303, 0.37, 1.175, cap);
        ring(0.289, 0.018, 0.951, cap);
        for (let i = 0; i < 48; i++) {
            const a = (i * tau) / 48;
            const ridge = mesh(new T.BoxGeometry(0.012, 0.31, 0.013), cap, 1.18);
            ridge.position.x = 0.305 * Math.sin(a);
            ridge.position.z = 0.305 * Math.cos(a);
            ridge.rotation.y = a;
        }
    } else if (part.kind === 'Carton') {
        mesh(new RoundedBoxGeometry(1.52, 2.5, 1.03, 3, 0.028));
    } else if (part.kind === 'Tube') {
        mesh(new T.CylinderGeometry(0.65, 0.47, 2.02, 72), body, 0.18);
        const cap = silver();
        cylinder(0.475, 0.365, -1.012, cap);
        ring(0.452, 0.018, -1.19, cap);
        ring(0.471, 0.008, -0.9, cap);
        ring(0.626, 0.026, 1.185);
    } else if (part.kind === 'Sphere') {
        mesh(new T.SphereGeometry(0.64, 64, 40));
    } else if (part.kind === 'Ring') {
        mesh(new T.TorusGeometry(0.69, 0.19, 32, 72));
    } else if (part.kind === 'Cube') {
        mesh(new RoundedBoxGeometry(1.2, 1.2, 1.2, 6, 0.11));
    } else {
        lathe([
            [0, -0.15],
            [1.63, -0.15],
            [1.666, -0.125],
            [1.666, 0.11],
            [1.65, 0.138],
            [1.619, 0.15],
            [0, 0.15],
        ]);
    }
    if (printable(part.kind)) {
        const canvas = document.createElement('canvas');
        canvas.width = 768;
        canvas.height = 1024;
        label = new T.CanvasTexture(canvas);
        label.colorSpace = T.SRGBColorSpace;
        label.anisotropy = 4;
        surface = new T.MeshStandardMaterial({
            map: label,
            transparent: true,
            roughness: part.kind === 'Can' ? 0.32 : 0.51,
            depthWrite: false,
        });
        const carton = part.kind === 'Carton',
            bottle = part.kind === 'Bottle',
            tube = part.kind === 'Tube';
        const obj = mesh(
            carton
                ? new T.PlaneGeometry(1.43, 1.91)
                : new T.CylinderGeometry(
                      tube ? 0.649 : bottle ? 0.604 : canRadius + 0.003,
                      tube ? 0.483 : bottle ? 0.604 : canRadius + 0.003,
                      tube ? 1.86 : bottle ? 1.68 : 2.04,
                      72,
                      1,
                      true,
                      -1.14,
                      2.28,
                  ),
            surface,
            bottle ? -0.46 : tube ? 0.18 : carton ? 0 : -0.078,
        );
        if (carton) obj.position.z = 0.519;
        obj.castShadow = false;
        obj.receiveShadow = false;
    }
    return { group, body, label, stamp: '', kind: part.kind, source: part.source };
}
type Model = ReturnType<typeof build>;

function printLabel(texture: T.CanvasTexture, part: Part, image: HTMLImageElement | undefined) {
    const canvas = texture.image as HTMLCanvasElement;
    const ctx = canvas.getContext('2d')!;
    const { width: w, height: h } = canvas;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(part.print / 100, part.print / 100);
    if (image) {
        const k = Math.min(w / image.width, h / image.height);
        ctx.drawImage(
            image,
            (-image.width * k) / 2,
            (-image.height * k) / 2,
            image.width * k,
            image.height * k,
        );
    } else if (part.label) {
        ctx.textAlign = 'center';
        ctx.fillStyle = part.ink;
        ctx.font = 'bold 31px Arial';
        if (part.motif) ctx.fillText('S T U D I O    /    0 1', 0, -393);
        ctx.font = '1000 252px Arial';
        ctx.save();
        ctx.scale(1, 1.19);
        ctx.fillText(part.label, 0, part.motif ? -87 : 75, 676);
        ctx.restore();
        ctx.fillStyle = part.kind === 'Tube' ? '#fa803f' : '#dfff62';
        ctx.save();
        ctx.translate(0, 111);
        for (let i = 0; part.motif && i < 26; i++) {
            ctx.rotate(tau / 26);
            ctx.beginPath();
            ctx.ellipse(0, 118, 16, 94, 0, 0, tau);
            ctx.fill();
        }
        ctx.restore();
        ctx.fillStyle = part.ink;
        ctx.font = 'bold 40px Arial';
        ctx.fillText(part.description, 0, 396, 638);
        ctx.font = '30px Arial';
        ctx.fillText(part.details, 0, 455, 634);
    }
    ctx.restore();
    texture.needsUpdate = true;
}
function disposeModel(model: Model) {
    const mats = new Set<T.Material>();
    model.group.traverse((node) => {
        if (node instanceof T.Mesh) {
            node.geometry.dispose();
            mats.add(node.material);
        }
    });
    for (const mat of mats) mat.dispose();
    model.label?.dispose();
}

export class SetRenderer {
    readonly gl: T.WebGLRenderer;
    private scene = new T.Scene();
    private camera = new T.PerspectiveCamera(36, 1, 0.1, 60);
    private environment: T.WebGLRenderTarget;
    private canEnvironment?: T.WebGLRenderTarget;
    private models = new Map<string, Model>();
    private key = new T.DirectionalLight();
    private edge = new T.DirectionalLight();
    private floor = new T.Mesh(
        new T.PlaneGeometry(80, 80),
        new T.ShadowMaterial({ opacity: 0.26 }),
    );
    private sky = new T.CanvasTexture(document.createElement('canvas'));
    private skyColor = '';
    private images = new Map<string, HTMLImageElement>();
    private ray = new T.Raycaster();

    constructor(canvas: HTMLCanvasElement) {
        this.gl = new T.WebGLRenderer({
            canvas,
            alpha: true,
            antialias: true,
            preserveDrawingBuffer: true,
        });
        this.gl.shadowMap.enabled = true;
        this.gl.shadowMap.type = T.VSMShadowMap;
        this.key.shadow.radius = 5;
        this.key.shadow.blurSamples = 7;
        this.gl.toneMapping = T.ACESFilmicToneMapping;
        this.gl.toneMappingExposure = 1;
        const room = new RoomEnvironment(),
            generator = new T.PMREMGenerator(this.gl);
        this.environment = generator.fromScene(room, 0.035);
        generator.dispose();
        room.dispose();
        this.scene.environment = this.environment.texture;
        this.scene.environmentIntensity = 0.6;
        this.sky.colorSpace = T.SRGBColorSpace;
        this.scene.background = this.sky;
        this.key.castShadow = true;
        this.key.shadow.mapSize.set(1024, 1024);
        Object.assign(this.key.shadow.camera, {
            left: -4,
            right: 4,
            top: 5,
            bottom: -4,
            near: 0.1,
            far: 26,
        });
        this.key.shadow.camera.updateProjectionMatrix();
        this.key.shadow.bias = -0.00016;
        this.key.shadow.normalBias = 0.012;
        this.floor.rotation.x = -Math.PI / 2;
        this.floor.position.y = -0.003;
        this.floor.receiveShadow = true;
        this.scene.add(
            this.floor,
            this.key,
            this.edge,
            new T.HemisphereLight(0xf7f4ff, 0x858692, 0.55),
        );
    }
    async prepare(doc: Shot) {
        const wanted = new Set(doc.parts.map((p) => p.artwork).filter((a): a is string => !!a));
        for (const key of this.images.keys()) if (!wanted.has(key)) this.images.delete(key);
        await Promise.all(
            [...wanted].map(async (source) => {
                let image = this.images.get(source);
                if (!image) {
                    image = new Image();
                    image.src = source;
                    this.images.set(source, image);
                }
                if (!image.complete || !image.naturalWidth) await image.decode();
            }),
        );
    }
    draw(doc: Shot, at: number, scale = 2 / 3, transparent = false) {
        this.scene.background = transparent ? null : this.sky;
        this.gl.setClearColor(0x000000, transparent ? 0 : 1);
        const [w, h] = shots[doc.format];
        const width = Math.round(w * scale),
            height = Math.round(h * scale);
        if (this.gl.domElement.width !== width || this.gl.domElement.height !== height)
            this.gl.setSize(width, height, false);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        const a = doc.orbit * rad,
            b = doc.elevation * rad,
            r = doc.distance;
        this.camera.position.set(
            r * Math.sin(a) * Math.cos(b),
            1.44 + r * Math.sin(b),
            r * Math.cos(a) * Math.cos(b),
        );
        this.camera.lookAt(0, 1.44, 0);
        this.key.color.set(doc.light);
        this.key.intensity = doc.power;
        this.key.position.set(
            6 * Math.sin(doc.direction * rad),
            6,
            6 * Math.cos(doc.direction * rad),
        );
        this.key.castShadow = doc.shadows;
        this.floor.visible = doc.shadows && !transparent;
        this.edge.color.set(doc.rim);
        this.edge.position.set(3, 3, -4);
        this.edge.intensity = doc.power * 0.83;
        if (this.skyColor !== doc.background) {
            this.skyColor = doc.background;
            const canvas = this.sky.image as HTMLCanvasElement;
            canvas.width = canvas.height = 512;
            const ctx = canvas.getContext('2d')!;
            const gradient = ctx.createRadialGradient(185, 212, 10, 235, 247, 390);
            gradient.addColorStop(
                0,
                new T.Color(doc.background).lerp(new T.Color('#ffffff'), 0.19).getStyle(),
            );
            gradient.addColorStop(0.63, doc.background);
            gradient.addColorStop(1, new T.Color(doc.background).multiplyScalar(0.68).getStyle());
            ctx.fillStyle = gradient;
            ctx.fillRect(0, 0, 512, 512);
            this.sky.needsUpdate = true;
        }
        for (const [id, model] of this.models) {
            if (
                !doc.parts.some(
                    (p) => p.id === id && p.kind === model.kind && p.source === model.source,
                )
            ) {
                this.scene.remove(model.group);
                disposeModel(model);
                this.models.delete(id);
            }
        }
        for (const p of doc.parts) {
            let model = this.models.get(p.id);
            if (!model) {
                if (p.kind === 'Can' && !this.canEnvironment) {
                    const pmrem = new T.PMREMGenerator(this.gl);
                    this.canEnvironment = canReflections(pmrem);
                    pmrem.dispose();
                }
                model = build(p, p.kind === 'Can' ? this.canEnvironment?.texture : undefined);
                this.models.set(p.id, model);
                this.scene.add(model.group);
            }
            const q = sample(p, at);
            const { group, body, label } = model;
            group.visible = !p.hidden;
            group.position.set(q.x, q.y, q.z);
            group.scale.setScalar(q.size);
            group.rotation.set(q.pitch * rad, q.yaw * rad, q.roll * rad, 'ZXY');
            body.color.set(p.color);
            body.metalness = p.metal;
            body.roughness = p.rough;
            if (label) {
                const stamp = JSON.stringify([
                    p.label,
                    p.ink,
                    p.print,
                    p.description,
                    p.details,
                    p.motif,
                ]);
                const image = p.artwork ? this.images.get(p.artwork) : undefined;
                if (model.stamp !== stamp || group.userData.image !== image) {
                    printLabel(label, p, image);
                    model.stamp = stamp;
                    group.userData.image = image;
                }
            }
        }
        this.gl.render(this.scene, this.camera);
    }
    // Map a reference pixel onto the printed surface once. The tracker can
    // then project the same physical point at candidate poses without a GPU readback.
    registration(id: string) {
        const group = this.models.get(id)!.group;
        const camera = this.camera;
        const { width, height } = this.gl.domElement;
        return {
            projection: new T.Matrix4().multiplyMatrices(
                camera.projectionMatrix,
                camera.matrixWorldInverse,
            ),
            surface: (x: number, y: number) => {
                this.ray.setFromCamera(
                    new T.Vector2((2 * (x + 0.5)) / width - 1, 1 - (2 * (y + 0.5)) / height),
                    camera,
                );
                const hit = this.ray.intersectObject(group, true)[0];
                return hit && group.worldToLocal(hit.point);
            },
        };
    }
    modelProjection(id: string) {
        const projection = new T.Matrix4().multiplyMatrices(
            this.camera.projectionMatrix,
            this.camera.matrixWorldInverse,
        );
        return projection.multiply(this.models.get(id)!.group.matrixWorld);
    }
    private pointer(x: number, y: number) {
        const rect = this.gl.domElement.getBoundingClientRect();
        this.ray.setFromCamera(
            new T.Vector2(
                ((x - rect.left) * 2) / rect.width - 1,
                1 - ((y - rect.top) * 2) / rect.height,
            ),
            this.camera,
        );
    }
    pick(x: number, y: number) {
        this.pointer(x, y);
        const groups = [...this.models.values()].map((m) => m.group).filter((g) => g.visible);
        return this.ray.intersectObjects(groups, true)[0]?.object.parent?.name;
    }
    project(x: number, y: number, object: Part, at: number) {
        this.pointer(x, y);
        const { x: cx, y: cy, z: cz } = sample(object, at);
        const plane = new T.Plane().setFromNormalAndCoplanarPoint(
            this.camera.getWorldDirection(new T.Vector3()),
            new T.Vector3(cx, cy, cz),
        );
        return this.ray.ray.intersectPlane(plane, new T.Vector3());
    }
    dispose() {
        for (const m of this.models.values()) disposeModel(m);
        this.floor.geometry.dispose();
        this.floor.material.dispose();
        this.sky.dispose();
        this.key.dispose();
        this.edge.dispose();
        this.canEnvironment?.dispose();
        this.environment.dispose();
        this.gl.dispose();
        this.models.clear();
        this.images.clear();
    }
}
