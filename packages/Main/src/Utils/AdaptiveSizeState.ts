import type { ShaderMaterial, DataTexture } from 'three';
import type PointCloudNode from 'Core/PointCloudNode';
import { computeVisibilityTextureData } from 'Utils/PointCloudUtils';

// State of the adaptive point size mode of a point cloud layer: the position
// of each visible node in the `visibleNodes` texture of the material, and
// whether this texture must be uploaded again.
// The material is passed to each call rather than stored, since the material
// of a layer can be replaced.
export default class AdaptiveSizeState {
    private _nodeToTextureIndex: Map<PointCloudNode, number> | undefined;
    private _needsUpdate = true;

    // Texel index of each node in the `visibleNodes` texture
    get nodeToTextureIndex(): ReadonlyMap<PointCloudNode, number> | undefined {
        return this._nodeToTextureIndex;
    }

    // Marks the texture as outdated, to call when the visible nodes change
    invalidate() {
        this._needsUpdate = true;
    }

    // Uploads the visible part of the octree into the `visibleNodes` texture,
    // if it is outdated.
    // The last texel is kept empty: nodes missing from the texture (when there
    // are too many visible nodes) point to it, which yields the lowest level of
    // detail.
    update(
        material: ShaderMaterial,
        root: PointCloudNode,
        visibleNodes: ReadonlySet<PointCloudNode>,
    ) {
        if (!this._needsUpdate) {
            return;
        }
        const texture = material.uniforms.visibleNodes.value as DataTexture;
        const { data, nodeToIndex } =
            computeVisibilityTextureData(root, visibleNodes, texture.image.width - 1);
        const textureData = texture.image.data as Uint8Array;
        textureData.fill(0);
        textureData.set(data);
        texture.needsUpdate = true;
        this._nodeToTextureIndex = nodeToIndex;
        this._needsUpdate = false;
    }

    // Sets the per-node uniforms of the material, right before the node is
    // drawn since all nodes share the same material.
    apply(material: ShaderMaterial, node: PointCloudNode) {
        const uniforms = material.uniforms;
        uniforms.nodeStartOffset.value = this._nodeToTextureIndex?.get(node)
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
}
