#!/usr/bin/env cwl-runner
cwlVersion: v1.2
class: CommandLineTool
label: Makes a small copy of a picture
baseCommand: [magick]

requirements:
  InlineJavascriptRequirement: {}

inputs:
  picture:
    type: File
    inputBinding: { position: 1 }
  size:
    type: int
    default: 256
    inputBinding:
      position: 2
      prefix: -thumbnail
      valueFrom: $(self)x$(self)

arguments:
  - position: 3
    valueFrom: $(inputs.picture.nameroot)-small.png

outputs:
  thumbnail:
    type: File
    outputBinding:
      glob: "*-small.png"
