import * as THREE from 'three';

/**
 * Zwift HoloReplay-inspired GLSL Fresnel hologram shader:
 * translucent core, crisp glowing cyan/emerald rim lighting, animated scanlines.
 */
export function createHoloReplayMaterial(
  colorHex: number = 0x06b6d4,
  rimColorHex: number = 0x67e8f9,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uRimColor: { value: new THREE.Color(rimColorHex) },
      uTime: { value: 0 },
      uDrafting: { value: 0 },
    },
    vertexShader: /* glsl */ `
      #include <skinning_pars_vertex>
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;

      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vLocalPos = transformed;
        vNormalView = normalize(normalMatrix * objectNormal);
        vec4 mvPos = modelViewMatrix * vec4(transformed, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uRimColor;
      uniform float uTime;
      uniform float uDrafting;

      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;

      void main() {
        vec3 n = normalize(vNormalView);
        vec3 v = normalize(vViewPos);
        float ndv = clamp(abs(dot(n, v)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndv, 2.1);
        float scan = 0.86 + 0.14 * sin(vLocalPos.y * 52.0 - uTime * 7.0);
        float pulse = 0.92 + 0.08 * sin(uTime * 3.2);

        vec3 baseCol = mix(uColor, vec3(0.05, 0.72, 0.56), uDrafting * 0.65);
        vec3 rimCol = mix(uRimColor, vec3(0.45, 0.98, 0.78), uDrafting * 0.8);

        vec3 finalColor = mix(baseCol, rimCol, fresnel * 0.92) * (1.0 + fresnel * 0.55) * pulse;
        float alpha = clamp(0.24 + fresnel * 0.76, 0.2, 0.94) * scan;

        gl_FragColor = vec4(finalColor, alpha);
      }
    `,
  });
}
