import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/** Bake a supplied, self-contained GLB into a reusable product turntable. */
export async function productTurntable(file: File) {
    if (!file.size || file.size > 12 * 1024 * 1024)
        throw new Error('Choose an embedded GLB model under 12 MB.');
    const bytes = await file.arrayBuffer(),
        view = new DataView(bytes);
    if (
        view.byteLength < 20 ||
        view.getUint32(0, true) !== 0x46546c67 ||
        view.getUint32(4, true) !== 2 ||
        view.getUint32(16, true) !== 0x4e4f534a
    )
        throw new Error('Expected a glTF 2 binary model.');
    const metadata = JSON.parse(
        new TextDecoder().decode(
            new Uint8Array(bytes, 20, view.getUint32(12, true)),
        ),
    );
    if (
        [...(metadata.buffers || []), ...(metadata.images || [])].some(
            (e) => e.uri,
        )
    )
        throw new Error('Embed all geometry and textures in the GLB file.');
    if (
        (metadata.nodes?.length || 0) > 500 ||
        (metadata.accessors || []).reduce(
            (n: number, a: { count: number }) => n + a.count,
            0,
        ) > 5_000_000
    )
        throw new Error('Simplify this model before importing it.');
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => {
        if (!url.startsWith('blob:') && !url.startsWith('data:'))
            throw new Error('External model resources are unavailable.');
        return url;
    });
    const model = (await new GLTFLoader(manager).parseAsync(bytes, '')).scene;
    const scene = new THREE.Scene(),
        pivot = new THREE.Group();
    const bounds = new THREE.Box3().setFromObject(model),
        size = bounds.getSize(new THREE.Vector3());
    const extent = Math.max(size.x, size.y, size.z);
    if (!Number.isFinite(extent) || extent <= 0)
        throw new Error('The model has no visible geometry.');
    model.position.sub(bounds.getCenter(new THREE.Vector3()));
    pivot.add(model);
    pivot.scale.setScalar(2 / extent);
    scene.add(pivot);
    const gl = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
    });
    const env = new RoomEnvironment(),
        pmrem = new THREE.PMREMGenerator(gl),
        radiance = pmrem.fromScene(env);
    try {
        gl.setSize(400, 400);
        gl.setClearColor(0xdce0dd);
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        scene.environment = radiance.texture;
        scene.add(new THREE.HemisphereLight(0xffffff, 0x515764, 1.8));
        const light = new THREE.DirectionalLight(0xffefdf, 3.5);
        light.position.set(3, 4, 3);
        scene.add(light);
        const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 50);
        camera.position.set(2, 1.15, 3);
        camera.lookAt(0, 0, 0);
        const atlas = document.createElement('canvas');
        atlas.width = 2400;
        atlas.height = 2400;
        const ctx = atlas.getContext('2d')!;
        for (let i = 0; i < 36; i++) {
            pivot.rotation.y = (i * 2 * Math.PI) / 36;
            gl.render(scene, camera);
            ctx.drawImage(
                gl.domElement,
                (i % 6) * 400,
                Math.floor(i / 6) * 400,
            );
        }
        return atlas.toDataURL('image/jpeg', 0.83).split(',')[1];
    } finally {
        model.traverse((o) => {
            if (o instanceof THREE.Mesh) {
                o.geometry.dispose();
                for (const m of Array.isArray(o.material)
                    ? o.material
                    : [o.material]) {
                    for (const t of Object.values(m))
                        if (t instanceof THREE.Texture) t.dispose();
                    m.dispose();
                }
            }
        });
        radiance.dispose();
        pmrem.dispose();
        env.dispose();
        gl.dispose();
        gl.forceContextLoss();
    }
}
