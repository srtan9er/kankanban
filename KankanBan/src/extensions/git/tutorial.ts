import type {ExtensionTutorial} from '../../core/tutorial-schema.ts';

// A task directory, mounted beneath face D by the common extension provider.
export const gitTutorial:ExtensionTutorial={
  "root": "git",
  "cards": [
    {
      "key": "git",
      "parent": null,
      "title": "extension/git.tutorial_gitTitle",
      "content": "extension/git.tutorial_gitBody",
      "role": "level",
      "level": "git"
    },
    {
      "key": "git_01",
      "parent": "git",
      "title": "extension/git.tutorial_git_01Title",
      "content": "extension/git.tutorial_git_01Body",
      "role": "step",
      "level": "git"
    },
    {
      "key": "git_02",
      "parent": "git",
      "title": "extension/git.tutorial_git_02Title",
      "content": "extension/git.tutorial_git_02Body",
      "role": "step",
      "level": "git"
    },
    {
      "key": "git_03",
      "parent": "git",
      "title": "extension/git.tutorial_git_03Title",
      "content": "extension/git.tutorial_git_03Body",
      "role": "step",
      "level": "git"
    },
    {
      "key": "git_04",
      "parent": "git",
      "title": "extension/git.tutorial_git_04Title",
      "content": "extension/git.tutorial_git_04Body",
      "role": "step",
      "level": "git"
    },
    {
      "key": "git_05",
      "parent": "git",
      "title": "extension/git.tutorial_git_05Title",
      "content": "extension/git.tutorial_git_05Body",
      "role": "step",
      "level": "git"
    },
    {
      "key": "git_06",
      "parent": "git",
      "title": "extension/git.tutorial_git_06Title",
      "content": "extension/git.tutorial_git_06Body",
      "role": "step",
      "level": "git"
    }
  ]
};
