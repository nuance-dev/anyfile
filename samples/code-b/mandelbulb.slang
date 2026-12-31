import camera;

interface IShape
{
    float distance(float3 p);
}

struct Bulb : IShape
{
    float power;
    int steps;

    float distance(float3 p)
    {
        float3 z = p;
        float dr = 1.0, r = 0.0;
        for (int i = 0; i < steps; i++)
        {
            r = length(z);
            if (r > 2.0) break;
            float theta = acos(z.z / r) * power;
            float phi = atan2(z.y, z.x) * power;
            dr = pow(r, power - 1.0) * power * dr + 1.0;
            z = pow(r, power) * float3(sin(theta) * cos(phi), sin(phi) * sin(theta), cos(theta)) + p;
        }
        return 0.5 * log(r) * r / dr;
    }
}

float march<S : IShape>(S shape, float3 origin, float3 dir)
{
    float t = 0;
    for (int i = 0; i < 128 && t < 8; i++)
    {
        float d = shape.distance(origin + dir * t);
        if (d < 1e-4) return t;
        t += d;
    }
    return -1;
}

[[vk::binding(0)]] RWTexture2D<float4> image;
ParameterBlock<Camera> camera;

[shader("compute")]
[numthreads(8, 8, 1)]
void computeMain(uint2 id : SV_DispatchThreadID)
{
    Ray ray = camera.rayThrough(id);
    float t = march(Bulb(8.0, 12), ray.origin, ray.direction);
    image[id] = t < 0 ? float4(0.02, 0.02, 0.05, 1) : float4(exp(-t).xxx, 1);
}
