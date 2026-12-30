import * as T from 'three';

// 330 mL, 202 neck, 211 body. Keep the original project's resting height.
export const canRadius = 0.75;
const segments = 112;
type Profile = [radius: number, height: number, shade?: number][];
type Place = (g: T.BufferGeometry, m?: T.MeshStandardMaterial, y?: number) => T.Mesh;

// Trace the outside skin continuously from the underside up to the lid. The
// shaded bands model occlusion deep inside the two stamped metal channels.
function turn(profile: Profile) {
    const g = new T.LatheGeometry(
        profile.map(([r, y]) => new T.Vector2(r, y)),
        segments,
    );
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length / 3; i++) {
        colors.fill(profile[i % profile.length][2] ?? 1, i * 3, i * 3 + 3);
    }
    g.setAttribute('color', new T.BufferAttribute(colors, 3));
    return g;
}

export function buildCan(place: Place) {
    const metal = new T.MeshStandardMaterial({
        color: 0xe3e5e5,
        roughness: 0.29,
        metalness: 0.88,
        vertexColors: true,
    });
    // The foot and the concave dome are drawn from the same sheet as the wall.
    // Only the small flat between radii .531 and .543 touches the surface.
    place(
        turn([
            [0, -1.072, 0.72],
            [0.065, -1.074, 0.76],
            [0.15, -1.085, 0.78],
            [0.25, -1.111, 0.81],
            [0.335, -1.146, 0.87],
            [0.401, -1.182, 0.86],
            [0.444, -1.215, 0.73],
            [0.473, -1.246, 0.54],
            [0.488, -1.285, 0.51],
            [0.498, -1.3, 0.62],
            [0.512, -1.308, 0.76],
            [0.531, -1.31, 0.93],
            [0.543, -1.31],
            [0.557, -1.306],
            [0.568, -1.295],
            [0.577, -1.275],
            [0.586, -1.255],
            [0.599, -1.241],
            [0.62, -1.229],
        ]),
        metal,
    );
    place(
        turn([
            [0.62, -1.229],
            [0.682, -1.197],
            [0.716, -1.175],
            [0.737, -1.15],
            [0.747, -1.128],
            [canRadius, -1.1],
            [canRadius, 0.944],
            [0.748, 0.987],
            [0.74, 1.019],
            [0.718, 1.052],
            [0.679, 1.094],
            [0.632, 1.141],
            [0.604, 1.174],
            [0.594, 1.193],
            [0.592, 1.218],
            [0.592, 1.239],
        ]),
    );
    // The rolled double seam stands proud of the neck. Inside the seam the
    // metal folds down into a countersink before rising back to the end panel.
    place(
        turn([
            [0.592, 1.239, 0.5],
            [0.607, 1.24, 0.61],
            [0.618, 1.244],
            [0.624, 1.251],
            [0.625, 1.279],
            [0.623, 1.289],
            [0.617, 1.296],
            [0.607, 1.299],
            [0.597, 1.298],
            [0.588, 1.292],
            [0.584, 1.284],
            [0.582, 1.266, 0.87],
            [0.56, 1.209, 0.67],
            [0.548, 1.17, 0.44],
            [0.538, 1.158, 0.26],
            [0.524, 1.154, 0.24],
            [0.513, 1.159, 0.32],
            [0.505, 1.175, 0.73],
            [0.5, 1.196],
            [0.492, 1.205],
            [0.476, 1.209],
            [0.459, 1.209],
            [0.449, 1.205, 0.86],
            [0.442, 1.202],
            [0.425, 1.202],
            [0, 1.202],
        ]),
        metal,
    );
    buildLid(place);
}

function buildLid(place: Place) {
    const aluminium = new T.MeshStandardMaterial({
        color: 0xd9dfdf,
        roughness: 0.21,
        metalness: 0.84,
    });
    const pressed = new T.MeshStandardMaterial({
        color: 0xbfc4c6,
        roughness: 0.38,
        metalness: 0.83,
    });
    const groove = new T.MeshStandardMaterial({
        color: 0x5c6066,
        roughness: 0.55,
        metalness: 0.67,
    });
    // A sealed tear panel under the nose of the stay-on tab.
    const panel = new T.Shape();
    panel.moveTo(0, -0.056);
    panel.bezierCurveTo(0.125, -0.056, 0.223, -0.17, 0.216, -0.252);
    panel.bezierCurveTo(0.212, -0.354, 0.113, -0.401, 0, -0.401);
    panel.bezierCurveTo(-0.113, -0.401, -0.212, -0.354, -0.216, -0.252);
    panel.bezierCurveTo(-0.223, -0.17, -0.125, -0.056, 0, -0.056);
    const score = place(new T.ShapeGeometry(panel), groove, 1.204);
    score.rotation.x = -Math.PI / 2;
    const inset = place(
        new T.ExtrudeGeometry(panel, {
            depth: 0.003,
            bevelThickness: 0.003,
            bevelSize: 0.004,
            bevelSegments: 2,
        }),
        pressed,
        1.206,
    );
    inset.scale.set(0.945, 0.927, 1);
    inset.rotation.x = -Math.PI / 2;
    inset.position.z = 0.018;
    // Pressed rails stiffen the panel on either side of the pull tab.
    for (const side of [-1, 1]) {
        const curve = new T.CatmullRomCurve3(
            [
                [0.156, -0.34],
                [0.25, -0.267],
                [0.334, -0.15],
                [0.351, -0.051],
                [0.33, 0.036],
                [0.284, 0.098],
            ].map(([x, z]) => new T.Vector3(side * x, 1.201, z)),
        );
        place(new T.TubeGeometry(curve, 32, 0.012, 10, false), aluminium);
    }

    const recess = place(
        turn([
            [0.198, 0],
            [0.19, 0.009],
            [0.185, 0.01],
            [0.18, 0.007],
            [0.173, 0.002, 0.7],
            [0.161, 0, 0.59],
            [0.115, 0, 0.5],
            [0, 0, 0.45],
        ]),
        new T.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.38,
            metalness: 0.86,
        }),
        1.204,
    );
    recess.scale.z = 0.79;
    recess.position.z = -0.237;
    const tab = new T.Shape();
    tab.moveTo(0, -0.121);
    tab.bezierCurveTo(0.114, -0.121, 0.149, -0.077, 0.145, -0.008);
    tab.bezierCurveTo(0.135, 0.119, 0.169, 0.213, 0.146, 0.288);
    tab.bezierCurveTo(0.128, 0.347, 0.068, 0.36, 0, 0.36);
    tab.bezierCurveTo(-0.068, 0.36, -0.128, 0.347, -0.146, 0.288);
    tab.bezierCurveTo(-0.169, 0.213, -0.135, 0.119, -0.145, -0.008);
    tab.bezierCurveTo(-0.149, -0.077, -0.114, -0.121, 0, -0.121);
    const finger = new T.Path();
    finger.absellipse(0, 0.22, 0.107, 0.087, 0, Math.PI * 2, true, 0);
    const bridge = new T.Path();
    bridge.moveTo(-0.094, 0.017);
    bridge.bezierCurveTo(-0.093, 0.13, 0.093, 0.13, 0.094, 0.017);
    bridge.bezierCurveTo(0.054, 0.089, -0.054, 0.089, -0.094, 0.017);
    tab.holes.push(finger, bridge);
    const handle = place(
        new T.ExtrudeGeometry(tab, {
            depth: 0.007,
            bevelThickness: 0.009,
            bevelSize: 0.008,
            bevelSegments: 4,
        }),
        aluminium,
        1.226,
    );
    handle.rotation.x = -Math.PI / 2 + 0.077;
    const stud = place(new T.SphereGeometry(0.045, 40, 16), aluminium, 1.236);
    stud.scale.y = 0.38;
}

// A pair of vertical softboxes describes the curvature of the lacquer.
// Low bounce cards catch in the standing foot, even at a level camera angle.
export function canReflections(generator: T.PMREMGenerator) {
    const room = new T.Scene();
    room.background = new T.Color(0.145, 0.155, 0.175);
    const plane = new T.PlaneGeometry();
    const card = (x: number, y: number, z: number, w: number, h: number, power: number) => {
        const material = new T.MeshBasicMaterial({ toneMapped: false });
        material.color.setScalar(power);
        const panel = new T.Mesh(plane, material);
        panel.scale.set(w, h, 1);
        panel.position.set(x, y, z);
        panel.lookAt(0, 0, 0);
        room.add(panel);
    };
    card(-5, 1, 1.7, 2.9, 11, 4.1);
    card(5, 0, 2, 1.1, 10, 2.8);
    card(3.5, 1, -4, 2.6, 9, 5);
    card(-3, 2, -5, 3, 10, 3.1);
    card(0, 5, -0.6, 10, 4, 2.4);
    card(-2, -4, 2, 6, 4, 1.9);
    card(3, -4, 1, 2, 6, 2.6);
    const map = generator.fromScene(room, 0.02);
    plane.dispose();
    for (const panel of room.children)
        (panel as T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>).material.dispose();
    return map;
}
