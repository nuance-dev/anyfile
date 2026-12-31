/* Bricks and mortar, drawn without a picture */
#define BW 0.25
#define BH 0.08
#define MORTAR 0.01

surface brick(
    float Ka = 1, Kd = 1, Ks = 0.2, roughness = 0.1;
    color brickColour = color (0.5, 0.15, 0.14);
    color mortarColour = color (0.5, 0.5, 0.5);)
{
    float ss = s / (BW + MORTAR);
    float tt = t / (BH + MORTAR);

    if (mod(tt * 0.5, 1) > 0.5)
        ss += 0.5;
    ss -= floor(ss);
    tt -= floor(tt);

    float w = smoothstep(0, 0.03, ss) - smoothstep(0.97, 1, ss);
    float h = smoothstep(0, 0.08, tt) - smoothstep(0.92, 1, tt);

    normal Nf = faceforward(normalize(N), I);
    vector V = -normalize(I);
    color Ct = mix(mortarColour, brickColour, w * h);

    Oi = Os;
    Ci = Os * (Ct * (Ka * ambient() + Kd * diffuse(Nf)) + Ks * specular(Nf, V, roughness));
}
