import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

type Device = 'phone' | 'monitor' | 'laptop';

/** Render reusable physical device meshes with the exact captured screen texture. */
export function deviceImages(
    desktop: HTMLImageElement,
    mobile: HTMLImageElement,
    feature: HTMLImageElement,
) {
    const gl = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        preserveDrawingBuffer: true,
    });
    const room = new RoomEnvironment(),
        pmrem = new THREE.PMREMGenerator(gl),
        lightMap = pmrem.fromScene(room);
    const metal = new THREE.MeshStandardMaterial({
        color: 0xb6b9bf,
        metalness: 0.85,
        roughness: 0.32,
    });
    const graphite = new THREE.MeshStandardMaterial({
        color: 0x181b21,
        metalness: 0.46,
        roughness: 0.35,
    });
    const keys = new THREE.MeshStandardMaterial({
        color: 0x24262b,
        roughness: 0.68,
    });
    function render(kind: Device, image: HTMLImageElement) {
        const scene = new THREE.Scene(),
            body = new THREE.Group(),
            geometries: THREE.BufferGeometry[] = [];
        const phone = kind === 'phone',
            laptop = kind === 'laptop',
            w = phone ? 2.6 : 6.5,
            h = (w * image.height) / image.width;
        const screen = new THREE.Group();
        body.add(screen);
        scene.add(body);
        scene.environment = lightMap.texture;
        const put = (
            geo: THREE.BufferGeometry,
            mat: THREE.Material,
            x: number,
            y: number,
            z: number,
            group: THREE.Group,
        ) => {
            geometries.push(geo);
            const item = new THREE.Mesh(geo, mat);
            item.position.set(x, y, z);
            group.add(item);
            return item;
        };
        const slab = (
            group: THREE.Group,
            width: number,
            height: number,
            depth: number,
            x: number,
            y: number,
            z: number,
            material: THREE.Material,
            radius = 0.07,
        ) =>
            put(
                new RoundedBoxGeometry(width, height, depth, 3, radius),
                material,
                x,
                y,
                z,
                group,
            );
        const rim = phone ? 0.15 : 0.18;
        slab(
            screen,
            w + rim * 2,
            h + rim * 2,
            phone ? 0.18 : 0.13,
            0,
            0,
            0,
            metal,
            phone ? 0.11 : 0.07,
        );
        slab(
            screen,
            w + rim * 1.7,
            h + rim * 1.7,
            0.05,
            0,
            0,
            0.083,
            graphite,
            phone ? 0.085 : 0.04,
        );
        const texture = new THREE.Texture(image);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.needsUpdate = true;
        const pixels = new THREE.MeshBasicMaterial({
            map: texture,
            toneMapped: false,
        });
        put(new THREE.PlaneGeometry(w, h), pixels, 0, 0, 0.112, screen);
        if (phone) {
            slab(
                screen,
                0.28,
                0.055,
                0.025,
                0,
                h / 2 + 0.06,
                0.116,
                graphite,
                0.013,
            );
            slab(
                screen,
                0.038,
                0.55,
                0.07,
                -w / 2 - rim,
                1.25,
                0,
                metal,
                0.012,
            );
        } else if (laptop) {
            // The hinge sits at the back edge of the keyboard deck.
            screen.rotation.x = -0.11;
            screen.position.set(0, h / 2 + 0.16, -1.48);
            slab(body, w + 0.48, 0.17, 3.3, 0, 0.05, 0.06, metal, 0.075);
            slab(body, w * 0.82, 0.045, 1.55, 0, 0.16, -0.42, graphite, 0.02);
            const keyGeo = new RoundedBoxGeometry(0.32, 0.053, 0.225, 2, 0.02);
            geometries.push(keyGeo);
            const keyboard = new THREE.InstancedMesh(keyGeo, keys, 56);
            body.add(keyboard);
            const matrix = new THREE.Matrix4();
            for (let row = 0; row < 4; row++)
                for (let col = 0; col < 14; col++) {
                    matrix.makeTranslation(
                        (col - 6.5) * 0.37,
                        0.2,
                        (row - 1.5) * 0.32 - 0.54,
                    );
                    keyboard.setMatrixAt(row * 14 + col, matrix);
                }
            slab(body, 1.72, 0.019, 0.71, 0, 0.145, 1.07, graphite, 0.014);
            slab(body, 1.68, 0.021, 0.67, 0, 0.149, 1.07, metal, 0.014);
        } else {
            screen.position.y = h / 2 + 0.72;
            slab(body, 0.38, 0.97, 0.31, 0, 0.52, -0.1, metal, 0.075);
            slab(body, 1.85, 0.11, 1.15, 0, 0.045, 0.05, metal, 0.045);
        }
        try {
            body.rotation.y = phone ? -0.14 : -0.13;
            const bounds = new THREE.Box3().setFromObject(body),
                center = bounds.getCenter(new THREE.Vector3());
            const scale = bounds.getSize(new THREE.Vector3()),
                aspect = phone ? 0.61 : 1.54;
            const camera = new THREE.PerspectiveCamera(28, aspect, 0.05, 90);
            const d =
                (Math.max(scale.y, scale.x / aspect) /
                    (2 * Math.tan((14 * Math.PI) / 180))) *
                    1.13 +
                scale.z * 0.4;
            camera.position
                .copy(center)
                .add(
                    new THREE.Vector3(0.04, laptop ? 0.21 : 0.06, 1)
                        .normalize()
                        .multiplyScalar(d),
                );
            camera.lookAt(center);
            scene.add(new THREE.HemisphereLight(0xffffff, 0x414654, 1.6));
            const light = new THREE.DirectionalLight(0xffffff, 2.5);
            light.position.set(-4, 7, 5);
            scene.add(light);
            gl.setSize(phone ? 440 : 920, phone ? 720 : 598, false);
            gl.setClearColor(0, 0);
            gl.render(scene, camera);
            const result = document.createElement('canvas');
            result.width = gl.domElement.width;
            result.height = gl.domElement.height;
            result.getContext('2d')!.drawImage(gl.domElement, 0, 0);
            return result;
        } finally {
            geometries.forEach((g) => g.dispose());
            texture.dispose();
            pixels.dispose();
        }
    }
    try {
        return {
            laptop: render('laptop', desktop),
            monitor: render('monitor', feature),
            phone: render('phone', mobile),
        };
    } finally {
        metal.dispose();
        graphite.dispose();
        keys.dispose();
        room.dispose();
        lightMap.dispose();
        pmrem.dispose();
        gl.dispose();
        gl.forceContextLoss();
    }
}
