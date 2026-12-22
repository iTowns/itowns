import * as THREE from 'three';
import { InstancedLabelManager } from '@itowns/labels';

// Labels ignore `scene.fog`: under a perspective camera they are dropped at
// this fraction of the fog band. `labelFar` is a distance from the eye, which
// matches fog depth only in perspective.
const FOG_LABEL_CUTOFF = 0.3;

/**
 * Draws the labels of the GPU label layers after the view's render and its
 * post-processing, with one `InstancedLabelManager` created on first use.
 */
class InstancedLabelRenderer {
    #renderer;
    // The label shader writes clip-space depth, which cannot be compared with
    // the logarithmic depth buffer: labels are drawn in a scene of their own,
    // over everything.
    #scene = new THREE.Scene();
    #manager = null;

    /**
     * @param {THREE.WebGLRenderer} renderer - The view's renderer.
     */
    constructor(renderer) {
        this.#renderer = renderer;
    }

    /** @returns {InstancedLabelManager} The label manager, created on first access. */
    get manager() {
        if (!this.#manager) {
            this.#manager = new InstancedLabelManager(this.#renderer, {
                autoUpdate: false,
                atlasFontSize: 32,
                downscale: 32,
                placementIntervalMs: 100,
                placementBudgetMs: 8,
                fadeDurationMs: 650,
                fadeGamma: 3,
                moveThresholdPx: 1,
                ndcCullMargin: 0.2,
                labelNear: 0,
                labelFar: Infinity,
                renderPenaltyMultiplier: 2,
                depthTest: false,
            });
            this.#scene.add(this.#manager.mesh);
        }
        return this.#manager;
    }

    /**
     * Places, fades and draws the labels, and requests another frame while
     * placement or fades are running. Does nothing before the manager exists.
     *
     * @param {View} view - The view being rendered.
     */
    render(view) {
        const manager = this.#manager;
        if (!manager) { return; }

        const camera = view.camera3D;
        const fog = view.scene.fog;
        manager.config.labelFar = fog?.isFog && camera.isPerspectiveCamera
            ? fog.near + (fog.far - fog.near) * FOG_LABEL_CUTOFF
            : Infinity;

        manager.update();
        manager.cull(camera);
        this.#renderer.render(this.#scene, view._camXR || camera);

        if (!manager.isSettled) {
            view.notifyChange(undefined, true);
        }
    }

    /** Releases the manager and its labels. */
    dispose() {
        if (!this.#manager) { return; }
        this.#manager.mesh.removeFromParent();
        this.#manager.dispose();
        this.#manager = null;
    }
}

export default InstancedLabelRenderer;
