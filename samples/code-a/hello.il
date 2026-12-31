// Hello from the floor below C#
.assembly extern mscorlib {}
.assembly Hello { .ver 1:0:0:0 }
.module Hello.exe

.class public auto ansi beforefieldinit Hello.Program
       extends [mscorlib]System.Object
{
  .method public hidebysig static void Main(string[] args) cil managed
  {
    .entrypoint
    .maxstack 2
    .locals init (int32 V_0)

    IL_0000:  ldc.i4.0
    IL_0001:  stloc.0
    IL_0002:  br.s       IL_0018

    IL_0004:  ldstr      "Hello number {0}"
    IL_0009:  ldloc.0
    IL_000a:  box        [mscorlib]System.Int32
    IL_000f:  call       void [mscorlib]System.Console::WriteLine(string, object)
    IL_0014:  ldloc.0
    IL_0015:  ldc.i4.1
    IL_0016:  add
    IL_0017:  stloc.0

    IL_0018:  ldloc.0
    IL_0019:  ldc.i4.5
    IL_001a:  blt.s      IL_0004
    IL_001c:  ret
  }
}
