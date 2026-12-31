#include <metal_stdlib>
using namespace metal;

struct VertexOut {
    float4 position [[position]];
    float2 uv;
};

struct BloomSettings {
    float threshold;
    float strength;
};

vertex VertexOut fullscreen(uint id [[vertex_id]]) {
    float2 uv = float2((id << 1) & 2, id & 2);
    return { float4(uv * float2(2, -2) + float2(-1, 1), 0, 1), uv };
}

fragment half4 brightPass(VertexOut in [[stage_in]],
                          texture2d<half> scene [[texture(0)]],
                          constant BloomSettings &settings [[buffer(0)]]) {
    constexpr sampler s(filter::linear, address::clamp_to_edge);
    half4 c = scene.sample(s, in.uv);
    half luma = dot(c.rgb, half3(0.2126h, 0.7152h, 0.0722h));
    return c * smoothstep(half(settings.threshold), half(settings.threshold) + 0.2h, luma);
}

kernel void combine(texture2d<half, access::read> scene [[texture(0)]],
                    texture2d<half, access::read> bloom [[texture(1)]],
                    texture2d<half, access::write> out  [[texture(2)]],
                    constant BloomSettings &settings    [[buffer(0)]],
                    uint2 at [[thread_position_in_grid]]) {
    half3 c = scene.read(at).rgb + bloom.read(at).rgb * half(settings.strength);
    out.write(half4(c / (c + 1.0h), 1.0h), at);
}
