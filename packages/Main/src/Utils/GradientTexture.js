import * as THREE from 'three';
import { createContext2D } from 'Utils/CanvasUtils';

const cache = new WeakMap();

// Taken from Potree. Copyright (c) 2011-2020, Markus Schütz All rights reserved.
// https://github.com/potree/potree/blob/develop/src/materials/PointCloudMaterial.js
function generateGradientTexture(gradient) {
    const size = 64;
    const context = createContext2D(size, size);
    context.rect(0, 0, size, size);
    const ctxGradient = context.createLinearGradient(0, 0, size, size);
    for (let i = 0; i < gradient.length; i++) {
        const step = gradient[i];
        ctxGradient.addColorStop(step[0], `#${step[1].getHexString()}`);
    }
    context.fillStyle = ctxGradient;
    context.fill();

    const texture = new THREE.CanvasTexture(context.canvas);
    texture.needsUpdate = true;
    texture.minFilter = THREE.LinearFilter;
    return texture;
}

export default function getGradientTexture(gradient) {
    let texture = cache.get(gradient);
    if (!texture) {
        texture = generateGradientTexture(gradient);
        cache.set(gradient, texture);
    }
    return texture;
}
