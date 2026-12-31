float4x4 WorldViewProjection;
float4x4 World;
float Thickness = 0.03f;
float4 Ink = float4(0.05f, 0.05f, 0.08f, 1);
texture Skin;

sampler SkinSampler = sampler_state
{
    Texture = <Skin>;
    MinFilter = Linear;
    MagFilter = Linear;
    AddressU = Wrap;
    AddressV = Wrap;
};

float4 OutlineVS(float4 position : POSITION0, float3 normal : NORMAL0) : POSITION0
{
    return mul(position + float4(normal * Thickness, 0), WorldViewProjection);
}

float4 OutlinePS() : COLOR0 { return Ink; }

void ToonVS(float4 position : POSITION0, float3 normal : NORMAL0, float2 uv : TEXCOORD0,
            out float4 oPosition : POSITION0, out float2 oUv : TEXCOORD0, out float3 oNormal : TEXCOORD1)
{
    oPosition = mul(position, WorldViewProjection);
    oNormal = mul(normal, (float3x3)World);
    oUv = uv;
}

float4 ToonPS(float2 uv : TEXCOORD0, float3 normal : TEXCOORD1) : COLOR0
{
    float light = dot(normalize(normal), normalize(float3(1, 1, 1)));
    return tex2D(SkinSampler, uv) * (light > 0.3f ? 1.0f : 0.55f);
}

technique Toon
{
    pass Outline { VertexShader = compile vs_2_0 OutlineVS(); PixelShader = compile ps_2_0 OutlinePS(); CullMode = CW; }
    pass Fill    { VertexShader = compile vs_2_0 ToonVS();    PixelShader = compile ps_2_0 ToonPS();    CullMode = CCW; }
}
