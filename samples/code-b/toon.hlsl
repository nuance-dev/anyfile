cbuffer Camera : register(b0)
{
    float4x4 viewProjection;
    float3 eye;
    float time;
};

cbuffer Model : register(b1) { float4x4 world; };

Texture2D albedo : register(t0);
SamplerState linearWrap : register(s0);

struct VSInput  { float3 position : POSITION; float3 normal : NORMAL; float2 uv : TEXCOORD0; };
struct PSInput  { float4 position : SV_Position; float3 normal : NORMAL; float2 uv : TEXCOORD0; float3 at : TEXCOORD1; };

PSInput VSMain(VSInput input)
{
    PSInput output;
    float4 at = mul(world, float4(input.position, 1.0f));
    output.position = mul(viewProjection, at);
    output.normal = mul((float3x3)world, input.normal);
    output.uv = input.uv;
    output.at = at.xyz;
    return output;
}

float4 PSMain(PSInput input) : SV_Target
{
    static const float3 sun = normalize(float3(0.4f, 0.9f, 0.3f));
    float3 n = normalize(input.normal);
    float3 v = normalize(eye - input.at);

    float light = floor(saturate(dot(n, sun)) * 3.0f + 0.5f) / 3.0f;
    float rim = smoothstep(0.6f, 0.7f, 1.0f - saturate(dot(n, v)));

    float3 base = albedo.Sample(linearWrap, input.uv).rgb;
    return float4(base * (0.35f + 0.65f * light) + rim * 0.25f, 1.0f);
}
