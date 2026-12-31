{-# LANGUAGE ForeignFunctionInterface #-}
-- | A thin binding to a C library.
module Zlib (version, StreamStatus (..), crc32) where

#include <zlib.h>

import Foreign
import Foreign.C

{#context lib="z" prefix="z"#}

{#enum define StreamStatus
  { Z_OK as Ok
  , Z_STREAM_END as Finished
  , Z_DATA_ERROR as BadData
  } deriving (Eq, Show)#}

{#fun pure unsafe zlibVersion as version {} -> `String' #}

{#pointer *z_stream as Stream newtype#}

crc32 :: CULong -> Ptr CUChar -> Int -> IO CULong
crc32 start buffer n =
  {#call unsafe crc32 as c_crc32#} start buffer (fromIntegral n)
