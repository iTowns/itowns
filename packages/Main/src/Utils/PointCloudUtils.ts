import type { ShaderMaterial, DataTexture } from 'three';
import type PointCloudNode from '../Core/PointCloudNode';

// Returns the Potree child index (0-7) of a node relative to its parent
// based on coordinates (convention: 4*dx + 2*dy + dz)
function getPotreeChildIndex(parent: PointCloudNode, child: PointCloudNode): number {
    const dx = child.x - parent.x * 2;
    const dy = child.y - parent.y * 2;
    const dz = child.z - parent.z * 2;
    return 4 * dx + 2 * dy + dz;
}

function encodeChildrenVisibility(node: PointCloudNode, nodeIndex: number,
    nodeToIndex: Map<PointCloudNode, number>): { minOffset: number; childVisibilityMask: number } {
    let minOffset = Infinity;
    let childVisibilityMask = 0;

    for (const child of node.children) {
        const childIndex = nodeToIndex.get(child);
        if (childIndex === undefined) {
            continue;
        }

        childVisibilityMask |= (1 << getPotreeChildIndex(node, child));

        const offset = childIndex - nodeIndex;
        if (offset < minOffset) {
            minOffset = offset;
        }
    }

    return {
        minOffset,
        childVisibilityMask,
    };
}

// Encoding the octree hierarchy in breadth-first order
// into a texture for adaptive point size rendering
// Explanation p36: https://www.cg.tuwien.ac.at/research/publications/2016/SCHUETZ-2016-POT/SCHUETZ-2016-POT-thesis.pdf
// At most `maxNodes` nodes are encoded: since the traversal is breadth-first,
// the deepest visible nodes are the ones left out.
export function computeVisibilityTextureData(
    root: PointCloudNode,
    visibleNodes: ReadonlySet<PointCloudNode> | readonly PointCloudNode[],
    maxNodes = Infinity,
) {
    const visibleSet = visibleNodes instanceof Set ? visibleNodes : new Set(visibleNodes);

    const nodeToIndex = new Map<PointCloudNode, number>();
    const queue: PointCloudNode[] = [root];
    let index = 0;
    while (queue.length > 0 && index < maxNodes) {
        const node = queue.shift() as PointCloudNode;
        if (!visibleSet.has(node)) {
            continue;
        }
        nodeToIndex.set(node, index++);
        for (const child of node.children) {
            queue.push(child);
        }
    }

    const data = new Uint8Array(nodeToIndex.size * 4);

    for (const [node, nodeIndex] of nodeToIndex) {
        const { minOffset, childVisibilityMask } =
            encodeChildrenVisibility(node, nodeIndex, nodeToIndex);

        if (minOffset === Infinity) {
            continue;
        }

        // Red channel: bitmask of which children are visible
        data[nodeIndex * 4] = childVisibilityMask;
        // Offset to child is stored on 2 bytes,
        // so it can support up to 65536 nodes per subtree.
        // The green channel contains the relative offset
        // to the node's first child (8 most significant bits)
        data[nodeIndex * 4 + 1] = minOffset >> 8;
        // The blue channel contains the relative offset
        // to the node's first child (8 least significant bits)
        data[nodeIndex * 4 + 2] = minOffset % 256;
    }

    return {
        data,
        nodeToIndex,
    };
}

// Uploads the visible part of the octree into the `visibleNodes` texture of
// an adaptive size material, and returns the texel index of each node.
// The last texel is kept empty: nodes missing from the texture (when there are
// too many visible nodes) point to it, which yields the lowest level of detail.
export function updateVisibilityTexture(
    material: ShaderMaterial,
    root: PointCloudNode,
    visibleNodes: ReadonlySet<PointCloudNode>,
) {
    const texture = material.uniforms.visibleNodes.value as DataTexture;
    const { data, nodeToIndex } =
        computeVisibilityTextureData(root, visibleNodes, texture.image.width - 1);
    const textureData = texture.image.data as Uint8Array;
    textureData.fill(0);
    textureData.set(data);
    texture.needsUpdate = true;
    return nodeToIndex;
}

// Sets the per-node uniforms of an adaptive size material, right before the
// node is drawn since all nodes share the same material.
export function setAdaptiveSizeUniforms(
    material: ShaderMaterial,
    node: PointCloudNode,
    nodeToIndex: Map<PointCloudNode, number> | undefined,
) {
    const uniforms = material.uniforms;
    uniforms.nodeStartOffset.value = nodeToIndex?.get(node)
        ?? uniforms.visibleNodes.value.image.width - 1;
    // Use box3D (projected in the local geometry coordinate frame) for
    // nodeSize and bboxMin, because the vertex shader positions are
    // expressed in that same local frame after CRS reprojection and
    // quaternion rotation applied by the parsers.
    const box = node.voxelOBB.box3D;
    box.getSize(uniforms.nodeSize.value);
    uniforms.nodeSpacing.value = node.pointSpacing;
    uniforms.nodeBBoxMin.value.copy(box.min);
    material.uniformsNeedUpdate = true;
}
