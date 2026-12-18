import * as THREE from 'three';
import color_layers_pars_fragment from './Chunk/color_layers_pars_fragment.glsl';
import elevation_pars_vertex from './Chunk/elevation_pars_vertex.glsl';
import elevation_vertex from './Chunk/elevation_vertex.glsl';
import geoid_vertex from './Chunk/geoid_vertex.glsl';
import mode_pars_fragment from './Chunk/mode_pars_fragment.glsl';
import mode_depth_fragment from './Chunk/mode_depth_fragment.glsl';
import mode_id_fragment from './Chunk/mode_id_fragment.glsl';
import overlay_fragment from './Chunk/overlay_fragment.glsl';
import overlay_pars_fragment from './Chunk/overlay_pars_fragment.glsl';
import precision_qualifier from './Chunk/precision_qualifier.glsl';
import projective_texturing_vertex from './Chunk/projective_texturing_vertex.glsl';
import projective_texturing_pars_vertex from './Chunk/projective_texturing_pars_vertex.glsl';
import projective_texturing_pars_fragment from './Chunk/projective_texturing_pars_fragment.glsl';

const itownsShaderChunk = {
    color_layers_pars_fragment,
    elevation_pars_vertex,
    elevation_vertex,
    geoid_vertex,
    mode_depth_fragment,
    mode_id_fragment,
    mode_pars_fragment,
    overlay_fragment,
    overlay_pars_fragment,
    precision_qualifier,
    projective_texturing_vertex,
    projective_texturing_pars_vertex,
    projective_texturing_pars_fragment,
};

/**
 * The ShaderChunkManager manages the itowns chunks shader.
 * It adds chunks to THREE.ShaderChunk to compile shaders
 *
 * In itowns, if you want access to `ShaderChunkManager` instance :
 *
 * ```js
 * import ShaderChunk from 'Renderer/Shader/ShaderChunk';
 * ```
 * or
 * ```js
 * const ShaderChunk = itowns.ShaderChunk';
 * ```
 *
 * @property {object} target - The target to install the chunks into.
 * @property {string} [path] - A path to add before a chunk name as a prefix.
 *
 * @category Renderer
 */
class ShaderChunkManager {
    /**
     * Constructs a new instance ShaderChunkManager.
     *
     * @param {object} target - The target to install the chunks into.
     * @param {string} [path] - A path to add before a chunk name as a prefix.
     *
     */
    constructor(target, path) {
        this.path = path;
        this.target = target;
        this.install();
    }
    /**
     * Install chunks in a target, for example THREE.ShaderChunk, with adding an
     * optional path.
     *
     * @param {object} target - The target to install the chunks into.
     * @param {object} chunks - The chunks to install. The key of each chunk will be
     * the name of installation of the chunk in the target (plus an optional path).
     * @param {string} [path] - A path to add before a chunk name as a prefix.
     *
     * @returns {object} The target with installed chunks.
     */
    install(target = this.target, chunks = itownsShaderChunk, path = this.path) {
        Object.keys(chunks).forEach((key) => {
            Object.defineProperty(this, key, {
                get: () => chunks[key],
            });
            target[path + key] = chunks[key];
        });
        return target;
    }
}

const ShaderChunk = new ShaderChunkManager(THREE.ShaderChunk, 'itowns/');

export default ShaderChunk;
