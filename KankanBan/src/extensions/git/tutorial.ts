import type {ExtensionTutorial} from '../../core/tutorial-schema.ts';

// A task directory, mounted beneath face D by the common extension provider.
export const gitTutorial:ExtensionTutorial={
  "root": "git",
  "cards": [
    {
      "key": "git",
      "parent": null,
      "title": "tutorial.gitTitle",
      "content": "tutorial.gitBody",
      "role": "level",
      "level": "git"
    },
    {
      "key": "git_01",
      "parent": "git",
      "title": "tutorial.git_01Title",
      "content": "tutorial.git_01Body",
      "role": "step",
      "level": "git"
    },
    {
      "key": "git_02",
      "parent": "git",
      "title": "tutorial.git_02Title",
      "content": "tutorial.git_02Body",
      "role": "step",
      "level": "git"
    },
    {
      "key": "git_03",
      "parent": "git",
      "title": "tutorial.git_03Title",
      "content": "tutorial.git_03Body",
      "role": "step",
      "level": "git"
    },
    {
      "key": "git_04",
      "parent": "git",
      "title": "tutorial.git_04Title",
      "content": "tutorial.git_04Body",
      "role": "step",
      "level": "git"
    },
    {
      "key": "git_05",
      "parent": "git",
      "title": "tutorial.git_05Title",
      "content": "tutorial.git_05Body",
      "role": "step",
      "level": "git"
    },
    {
      "key": "git_06",
      "parent": "git",
      "title": "tutorial.git_06Title",
      "content": "tutorial.git_06Body",
      "role": "step",
      "level": "git"
    }
  ]
};
