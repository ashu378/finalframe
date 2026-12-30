import { BufferGeometry, Color, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from 'three';

// Read positions and triangle indices directly from a single binary chunk.
// No loader, URI resolver or embedded image decoder runs on imported models.
const limit = 6 * 1024 * 1024;
export const maxMeshes = 3;
const bad = 'Choose a self-contained GLB 2.0 with static, uncompressed triangles.';
function valid(condition: unknown, message = bad): asserts condition {
    if (!condition) throw Error(message);
}
function integer(value: number) {
    return Number.isSafeInteger(value) && value >= 0;
}
function vector(value: number[], n: number) {
    valid(
        Array.isArray(value) &&
            value.length === n &&
            value.every((a) => Number.isFinite(a) && Math.abs(a) < 1e9),
    );
    return value;
}
type Node = {
    mesh?: number;
    children?: number[];
    matrix?: number[];
    translation?: number[];
    rotation?: number[];
    scale?: number[];
};
type Accessor = {
    bufferView: number;
    count: number;
    byteOffset?: number;
    componentType: number;
    type: string;
    sparse?: unknown;
    normalized?: boolean;
};
type Primitive = {
    mode?: number;
    attributes: { POSITION: number };
    indices?: number;
    extensions?: unknown;
    material?: number;
};
type Model = {
    scene?: number;
    scenes?: { nodes: number[] }[];
    nodes?: Node[];
    buffers: { byteLength: number }[];
    bufferViews: {
        buffer: number;
        byteOffset?: number;
        byteLength: number;
        byteStride?: number;
        extensions?: unknown;
    }[];
    accessors: Accessor[];
    meshes: { primitives: Primitive[] }[];
    materials?: { pbrMetallicRoughness?: { baseColorFactor?: number[] } }[];
    skins?: unknown[];
    extensionsRequired?: string[];
};

export function readGLB(encoded: string) {
    valid(typeof encoded === 'string' && encoded.length <= (limit * 4) / 3);
    const binary = atob(encoded);
    valid(binary.length <= limit && binary.length >= 28);
    const bytes = Uint8Array.from(binary, (x) => x.charCodeAt(0));
    const data = new DataView(bytes.buffer);
    const u32 = (p: number) => data.getUint32(p, true);
    valid(u32(0) === 0x46546c67 && u32(4) === 2 && u32(8) === bytes.length && u32(16) === 0x4e4f534a);
    const jsonSize = u32(12);
    valid(jsonSize <= 1024 * 1024 && 28 + jsonSize <= bytes.length && jsonSize % 4 === 0);
    const source = new TextDecoder().decode(bytes.subarray(20, 20 + jsonSize));
    const model: Model = JSON.parse(source, (name, value) => {
        valid(name !== 'uri', 'External resources are unavailable. Embed all data in a single GLB.');
        return value;
    });
    const base = 28 + jsonSize;
    valid(u32(base - 4) === 0x004e4942 && base + u32(base - 8) === bytes.length);
    valid(Array.isArray(model.buffers) && model.buffers.length === 1);
    const size = model.buffers[0].byteLength;
    valid(integer(size) && base + size <= bytes.length);
    valid(!model.skins?.length && !model.extensionsRequired?.length && Array.isArray(model.meshes));
    valid(Array.isArray(model.accessors) && Array.isArray(model.bufferViews));
    function accessor(index: number, position: boolean) {
        valid(integer(index));
        const a = model.accessors[index];
        valid(
            a && !a.sparse && !a.normalized && integer(a.bufferView) && integer(a.count) && a.count > 0,
        );
        const v = model.bufferViews[a.bufferView];
        valid(v && !v.extensions && v.buffer === 0);
        const width = position ? 12 : a.componentType === 5125 ? 4 : a.componentType === 5123 ? 2 : 1;
        valid(
            position
                ? a.type === 'VEC3' && a.componentType === 5126
                : a.type === 'SCALAR' && [5121, 5123, 5125].includes(a.componentType),
        );
        const offset = a.byteOffset ?? 0,
            start = v.byteOffset ?? 0,
            stride = v.byteStride ?? width;
        valid([offset, start, stride, v.byteLength].every(integer) && stride >= width && stride <= 252);
        valid(start + v.byteLength <= size && offset + (a.count - 1) * stride + width <= v.byteLength);
        return { width, count: a.count, at: (i: number) => base + start + offset + i * stride };
    }
    const positions: number[] = [],
        indices: number[] = [];
    const point = new Vector3();
    let firstTint: string | undefined;
    let calls = 0;
    function mesh(index: number, matrix: Matrix4) {
        valid(integer(index));
        const object = model.meshes[index];
        valid(Array.isArray(object?.primitives));
        for (const p of object.primitives) {
            valid((p.mode ?? 4) === 4 && !p.extensions);
            const xyz = accessor(p.attributes.POSITION, true);
            const elements = p.indices === undefined ? null : accessor(p.indices, false);
            const count = elements?.count ?? xyz.count,
                offset = positions.length / 3;
            valid(count % 3 === 0);
            valid(
                ++calls <= 1000 && offset + xyz.count <= 300000 && indices.length + count <= 300000,
                'Simplify the model to 100,000 triangles or fewer.',
            );
            if (!firstTint && p.material !== undefined) {
                const tint = model.materials?.[p.material]?.pbrMetallicRoughness?.baseColorFactor;
                if (tint) firstTint = '#' + new Color().fromArray(vector(tint, 4)).getHexString();
            }
            for (let i = 0; i < xyz.count; i++) {
                const pos = xyz.at(i);
                point
                    .set(
                        data.getFloat32(pos, true),
                        data.getFloat32(pos + 4, true),
                        data.getFloat32(pos + 8, true),
                    )
                    .applyMatrix4(matrix);
                valid(Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z)) < 1e9);
                positions.push(point.x, point.y, point.z);
            }
            for (let i = 0; i < count; i++) {
                const pos = elements?.at(i) ?? 0;
                const index = !elements
                    ? i
                    : elements.width === 4
                      ? u32(pos)
                      : elements.width === 2
                        ? data.getUint16(pos, true)
                        : data.getUint8(pos);
                valid(index < xyz.count);
                indices.push(index + offset);
            }
        }
    }
    const visited = new Set<number>();
    function visit(index: number, parent: Matrix4, depth: number) {
        valid(integer(index) && depth <= 48 && !visited.has(index) && visited.size < 500);
        visited.add(index);
        const node = model.nodes?.[index];
        valid(node);
        const local = node.matrix
            ? new Matrix4().fromArray(vector(node.matrix, 16))
            : new Matrix4().compose(
                  new Vector3().fromArray(vector(node.translation ?? [0, 0, 0], 3)),
                  new Quaternion().fromArray(vector(node.rotation ?? [0, 0, 0, 1], 4)).normalize(),
                  new Vector3().fromArray(vector(node.scale ?? [1, 1, 1], 3)),
              );
        const matrix = local.premultiply(parent);
        if (node.mesh !== undefined) mesh(node.mesh, matrix);
        if (node.children) {
            valid(Array.isArray(node.children));
            for (const child of node.children) visit(child, matrix, depth + 1);
        }
    }
    const roots = model.scenes?.[model.scene ?? 0]?.nodes;
    if (roots) {
        valid(Array.isArray(roots));
        for (const root of roots) visit(root, new Matrix4(), 0);
    } else {
        valid(model.meshes.length <= 500);
        for (let i = 0; i < model.meshes.length; i++) mesh(i, new Matrix4());
    }
    valid(indices.length);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeBoundingBox();
    const dimensions = geometry.boundingBox!.getSize(new Vector3());
    const extent = Math.max(dimensions.x, dimensions.y, dimensions.z);
    valid(extent > 1e-6);
    const scale = 2.4 / extent;
    geometry.center().scale(scale, scale, scale);
    geometry.computeVertexNormals();
    return { geometry, height: dimensions.y * scale, color: firstTint ?? '#bfc4da' };
}
export async function glbFile(file: File) {
    valid(file.size > 0 && file.size <= limit, 'Choose a GLB up to 6 MB.');
    const source = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',').at(-1) ?? '');
        reader.onerror = () => reject(Error('Could not read the selected file.'));
        reader.readAsDataURL(file);
    });
    const { geometry, height, color } = readGLB(source);
    geometry.dispose();
    return { source, height, color };
}
