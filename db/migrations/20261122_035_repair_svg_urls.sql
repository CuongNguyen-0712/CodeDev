BEGIN;

ALTER TABLE community.team
    ALTER COLUMN image_url SET DEFAULT '/image/static/logo.svg';

UPDATE community.team
SET image_url = '/image/static/logo.svg'
WHERE image_url = '/image/static/default.svg';

UPDATE catalog.language
SET logo = '/icons/objectivec/objectivec-plain.svg'
WHERE logo = '/icons/objectivec/objectivec-original.svg';

UPDATE catalog.language
SET logo = '/icons/devicon/devicon-original.svg'
WHERE logo IN (
    '/image/static/default.svg',
    '/icons/ada/ada-original.svg',
    '/icons/assembly/assembly-original.svg',
    '/icons/commonlisp/commonlisp-original.svg',
    '/icons/lisp/lisp-original.svg',
    '/icons/pascal/pascal-original.svg',
    '/icons/reasonml/reasonml-original.svg',
    '/icons/scheme/scheme-original.svg',
    '/icons/sed/sed-original.svg',
    '/icons/smalltalk/smalltalk-original.svg',
    '/icons/tcl/tcl-original.svg',
    '/icons/v/v-original.svg',
    '/icons/verilog/verilog-original.svg',
    '/icons/vhdl/vhdl-original.svg'
);

COMMIT;
